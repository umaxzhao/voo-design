/** Selection colours: the unique fill/stroke colours across a multi-selection. */

import PropTypes from "prop-types";
import { MousePointer2 } from "lucide-react";
import { isCssGradient } from "../../color_picker/gradient_fill.js";
import { useI18n } from "../../use_i18n.js";
import { StaticSection } from "./property_section.jsx";
import EditorTooltip from "../editor_tooltip.jsx";

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function paintColour(value) {
  if (typeof value !== "string") return null;
  const colour = value.trim();
  if (!HEX.test(colour)) return isCssGradient(colour) ? colour : null;
  const digits = colour.slice(1).toUpperCase();
  return "#" + (digits.length <= 4 ? [...digits].map(digit => digit + digit).join("") : digits);
}

/** Both the palette and a replacement must traverse the same visible paint slots. */
function* visiblePaints(node) {
  function* stack(key, field) {
    for (const [index, paint] of (node[key] ?? []).entries()) {
      if (paint && paint.visible !== false) yield { value: paint[field], key, field, index };
    }
  }
  if (Array.isArray(node.fills)) yield* stack("fills", "fill");
  else if (!node.fillHidden) yield { value: node.fill, key: "fill" };
  if (Array.isArray(node.strokeFills) && node.strokeFills.length) yield* stack("strokeFills", "fill");
  else if (!node.strokeHidden) yield { value: node.stroke, key: "stroke" };
  if (Array.isArray(node.strokes)) yield* stack("strokes", "stroke");
}

/** Keep each visible gradient intact; its stops are not separate page paints. */
export function selectionColours(nodes = []) {
  const seen = new Map();
  for (const node of nodes) {
    for (const { value } of visiblePaints(node)) {
      const colour = paintColour(value);
      if (!colour) continue;
      const entry = seen.get(colour) ?? { colour, gradient: isCssGradient(colour), nodes: new Set() };
      entry.nodes.add(node.id);
      seen.set(colour, entry);
    }
  }
  return [...seen.values()].map((entry) => ({ ...entry, nodes: [...entry.nodes] }));
}

export function replaceSelectionColour(engine, nodeIds = [], oldColour, newColour) {
  const target = paintColour(oldColour);
  let next = paintColour(newColour);
  if (!engine || !target || !next || !nodeIds.length) return false;
  // The native picker supplies RGB only. Preserve embedded alpha for imported colours.
  if (HEX.test(target) && target.length === 9 && HEX.test(next) && next.length === 7) {
    next += target.slice(7);
  }
  if (next === target) return false;

  const selected = new Set(nodeIds);
  let changed = false;
  for (const node of engine.getDocument()?.nodes ?? []) {
    if (!selected.has(node.id)) continue;
    const patch = {};
    for (const { value, key, field, index } of visiblePaints(node)) {
      if (paintColour(value) !== target) continue;
      if (index === undefined) {
        patch[key] = next;
      } else {
        patch[key] ??= [...node[key]];
        patch[key][index] = { ...node[key][index], [field]: next };
        // Stacked fills and legacy stroke paints can mirror the primary scalar.
        if (index === 0 && key !== "strokes") {
          const primary = key === "fills" ? "fill" : "stroke";
          if (paintColour(node[primary]) === target) patch[primary] = next;
        }
      }
    }
    if (Object.keys(patch).length) {
      engine.updateNode(node.id, patch, { commit: false });
      changed = true;
    }
  }
  if (changed) engine.commit("editor.history.entry.color");
  return changed;
}

export default function SelectionColorsSection({ selectedNodes = [], engine }) {
  const { t } = useI18n();
  const colours = selectionColours(selectedNodes);
  if (colours.length === 0) return null;

  return (
    <StaticSection
      title={t("editor.props.selectionColors")}
      storageKey="selectionColours"
    >
      <div className="flex flex-col gap-1.5">
        {colours.map((entry) => {
          const isHex = !entry.gradient;
          const hexValue = entry.colour.slice(0, 7);
          return (
            <div
              key={entry.colour}
              className="group flex min-h-7 items-center gap-2 rounded-xl bg-neutral-800 px-2.5 transition-colors hover:bg-neutral-800/80"
            >
              <label
                className={`relative h-3.5 w-3.5 shrink-0 overflow-hidden rounded-full focus-within:ring-2 focus-within:ring-[#a7ffd4] focus-within:ring-offset-1 focus-within:ring-offset-neutral-800 ${isHex ? "cursor-pointer" : ""}`}
                title={isHex ? t("editor.props.customColour") : undefined}
                style={{ background: entry.colour, backgroundSize: "100% 100%" }}
              >
                {isHex ? (
                  <input
                    type="color"
                    value={hexValue}
                    onChange={(event) =>
                      replaceSelectionColour(
                        engine,
                        entry.nodes,
                        entry.colour,
                        event.target.value.toUpperCase(),
                      )
                    }
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                    aria-label={`${t("editor.props.customColour")} ${entry.colour}`}
                  />
                ) : null}
              </label>
              <span className="min-w-0 flex-1 truncate text-[11px] font-mono uppercase text-neutral-200">
                {entry.gradient ? t("editor.props.gradientLabel") : entry.colour}
              </span>
              <span className="shrink-0 text-[10px] font-mono tabular-nums text-neutral-400">
                ×{entry.nodes.length}
              </span>
              <EditorTooltip title={t("editor.props.selectLayersUsingColour")} className="shrink-0">
                <button
                  type="button"
                  onClick={() => engine?.selectMany?.(entry.nodes)}
                  title={t("editor.props.selectLayersUsingColour")}
                  aria-label={`${t("editor.props.selectLayersUsingColour")} ${entry.colour}`}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-neutral-400 opacity-60 transition-opacity hover:opacity-100 hover:text-neutral-100 focus-visible:opacity-100"
                >
                  <MousePointer2 size={12} aria-hidden="true" />
                </button>
              </EditorTooltip>
            </div>
          );
        })}
      </div>
    </StaticSection>
  );
}

SelectionColorsSection.propTypes = {
  selectedNodes: PropTypes.array,
  engine: PropTypes.object,
};
