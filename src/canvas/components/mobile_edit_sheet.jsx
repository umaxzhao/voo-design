import { useEffect, useState } from "react";
import {
  Brush,
  Circle,
  Copy,
  Crop,
  Eraser,
  Eye,
  EyeOff,
  Frame,
  Hand,
  Lock,
  MousePointer2,
  PenTool,
  Pipette,
  Redo2,
  Scan,
  Square,
  Trash2,
  Type,
  Undo2,
  Unlock,
} from "lucide-react";
import { TOOL } from "../editor/editor_constants.js";
import ScrubField from "./scrub_field.jsx";
import { useI18n } from "../use_i18n.js";
import EditorTooltip from "./editor_tooltip.jsx";

const MOBILE_TOOLS = [
  { id: TOOL.SELECT, labelKey: "editor.tool.select", icon: MousePointer2 },
  { id: TOOL.HAND, labelKey: "editor.tool.hand", icon: Hand },
  { id: TOOL.FRAME, labelKey: "editor.tool.frame", icon: Frame },
  { id: TOOL.RECT, labelKey: "editor.tool.rect", icon: Square },
  { id: TOOL.ELLIPSE, labelKey: "editor.tool.ellipse", icon: Circle },
  { id: TOOL.TEXT, labelKey: "editor.tool.text", icon: Type },
  { id: TOOL.PEN, labelKey: "editor.tool.pen", icon: PenTool },
  { id: TOOL.BRUSH, labelKey: "editor.tool.brush", icon: Brush },
  { id: TOOL.ERASER, labelKey: "editor.tool.eraser", icon: Eraser },
  { id: TOOL.MARQUEE, labelKey: "editor.tool.marquee", icon: Scan },
  { id: TOOL.CROP, labelKey: "editor.tool.crop", icon: Crop },
  { id: TOOL.DROPPER, labelKey: "editor.tool.dropper", icon: Pipette },
];

const QUICK_SWATCHES = [
  "#FFFFFF",
  "#D4D4D4",
  "#525252",
  "#171717",
  "#000000",
  "#B2FFD6",
  "#E5B2FF",
  "#FFE066",
  "#60A5FA",
  "#F87171",
];

function readEditorSnapshot() {
  const editor = typeof window !== "undefined" ? window.__vooEditor : null;
  if (!editor) {
    return {
      editor: null,
      tool: TOOL.SELECT,
      nodes: [],
      selectedIds: [],
      backgroundColor: "#525252",
    };
  }
  const doc = editor.getDocument?.() ?? editor.getDoc?.() ?? {};
  return {
    editor,
    tool: editor.getTool?.() ?? TOOL.SELECT,
    nodes: Array.isArray(doc.nodes) ? doc.nodes : [],
    selectedIds: editor.getSelectedIds?.() ?? [],
    backgroundColor: doc.backgroundColor || "#525252",
  };
}

function buildDisplayLayers(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depthOf = (node) => {
    let depth = 0;
    let cur = node;
    const seen = new Set();
    while (cur?.parentId && byId.has(cur.parentId) && !seen.has(cur.id)) {
      seen.add(cur.id);
      depth += 1;
      cur = byId.get(cur.parentId);
    }
    return depth;
  };
  return [...nodes].reverse().map((node) => ({ node, depth: depthOf(node) }));
}

/**
 * PC-consistent mobile bottom edit panel:
 * - Top: single horizontal icon-only scrollable toolbar + Undo/Redo
 * - Bottom split: Left = Layers tree, Right = Properties inspector (all visible on one page)
 */
export default function MobileEditSheet() {
  const { t } = useI18n();
  const [snap, setSnap] = useState(readEditorSnapshot);

  useEffect(() => {
    const sync = () => setSnap(readEditorSnapshot());
    sync();
    const editor = typeof window !== "undefined" ? window.__vooEditor : null;
    const unsubscribe = editor?.subscribeRender?.(sync);
    const poll = !unsubscribe ? setInterval(sync, 400) : null;
    return () => {
      unsubscribe?.();
      if (poll) clearInterval(poll);
    };
  }, []);

  const { editor, tool, nodes, selectedIds, backgroundColor } = snap;
  const selectedNode =
    selectedIds.length > 0
      ? nodes.find((n) => n.id === selectedIds[0]) ?? null
      : null;

  const updateSelected = (patch) => {
    if (!editor || !selectedNode) return;
    editor.updateNode?.(selectedNode.id, patch);
  };

  const displayLayers = buildDisplayLayers(nodes);

  return (
    <section
      data-testid="mobile-edit-sheet"
      aria-label={t("mobile.edit.tabTools")}
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl bg-neutral-900 text-neutral-200"
    >
      {/* Top single-row icon-only scrollable toolbar + pinned Undo/Redo */}
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-white/[0.06] px-2">
        <div
          role="toolbar"
          aria-label={t("mobile.edit.tabTools")}
          className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
        >
          {MOBILE_TOOLS.map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            const label = t(item.labelKey);
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`mobile-tool-${item.id}`}
                aria-label={label}
                title={label}
                aria-pressed={active}
                onClick={() => {
                  editor?.setTool?.(item.id);
                  setSnap(readEditorSnapshot());
                }}
                className={`flex size-8 shrink-0 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                  active
                    ? "bg-white/[0.14] text-[#b2ffd6]"
                    : "text-neutral-400 hover:bg-white/[0.08] hover:text-neutral-100"
                }`}
              >
                <Icon size={15} strokeWidth={1.5} aria-hidden="true" />
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-0.5 border-l border-white/[0.06] pl-1">
          <EditorTooltip title={t("editor.undo")}>
            <button
              type="button"
              aria-label={t("editor.undo")}
              title={t("editor.undo")}
              onClick={() => void editor?.undo?.()}
              className="flex size-8 items-center justify-center rounded-full text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-100"
            >
              <Undo2 size={14} strokeWidth={1.5} />
            </button>
          </EditorTooltip>
          <EditorTooltip title={t("editor.redo")}>
            <button
              type="button"
              aria-label={t("editor.redo")}
              title={t("editor.redo")}
              onClick={() => void editor?.redo?.()}
              className="flex size-8 items-center justify-center rounded-full text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-100"
            >
              <Redo2 size={14} strokeWidth={1.5} />
            </button>
          </EditorTooltip>
        </div>
      </div>

      {/* Bottom 2-column split: Left = Layers, Right = Properties */}
      <div className="grid min-h-0 flex-1 grid-cols-12">
        {/* Left column: Layers */}
        <div
          data-testid="mobile-edit-layers"
          className="col-span-5 flex min-h-0 flex-col border-r border-white/[0.06]"
        >
          <div className="flex h-7 shrink-0 items-center justify-between px-2.5">
            <span className="text-[10px] font-medium text-neutral-400">
              {t("mobile.edit.tabLayers")}
            </span>
            {selectedNode ? (
              <div className="flex items-center gap-0.5">
                <EditorTooltip title={t("editor.duplicate")}>
                  <button
                    type="button"
                    aria-label={t("editor.duplicate")}
                    title={t("editor.duplicate")}
                    onClick={() => editor?.duplicateSelected?.()}
                    className="flex size-5 items-center justify-center rounded-md text-neutral-400 hover:bg-white/[0.08] hover:text-neutral-100"
                  >
                    <Copy size={11} strokeWidth={1.5} />
                  </button>
                </EditorTooltip>
                <EditorTooltip title={t("editor.delete")}>
                  <button
                    type="button"
                    aria-label={t("editor.delete")}
                    title={t("editor.delete")}
                    onClick={() => editor?.deleteSelected?.()}
                    className="flex size-5 items-center justify-center rounded-md text-neutral-400 hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    <Trash2 size={11} strokeWidth={1.5} />
                  </button>
                </EditorTooltip>
              </div>
            ) : null}
          </div>

          <div className="ui-scroll min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
            {displayLayers.length === 0 ? (
              <div className="flex h-full min-h-16 items-center justify-center px-2 text-center text-[10px] text-neutral-400">
                {t("mobile.edit.noLayers")}
              </div>
            ) : (
              <div className="flex flex-col gap-0.5">
                {displayLayers.map(({ node, depth }) => {
                  const selected = selectedIds.includes(node.id);
                  return (
                    <div
                      key={node.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => editor?.select?.(node.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          editor?.select?.(node.id);
                        }
                      }}
                      style={{ paddingLeft: 8 + Math.min(depth, 3) * 10 }}
                      className={`flex h-7 items-center gap-1 rounded-lg pr-1 text-[11px] transition-colors ${
                        selected
                          ? "bg-neutral-800 text-neutral-100"
                          : "text-neutral-300 hover:bg-white/[0.05]"
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {node.name || node.kind}
                      </span>
                      <button
                        type="button"
                        aria-label={t(
                          node.visible === false
                            ? "editor.show"
                            : "editor.hide",
                        )}
                        onClick={(e) => {
                          e.stopPropagation();
                          editor?.updateNode?.(node.id, {
                            visible: node.visible === false,
                          });
                        }}
                        className={`flex size-5 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:text-neutral-100 ${
                          selected || node.visible === false
                            ? "opacity-100"
                            : "opacity-0"
                        }`}
                      >
                        {node.visible === false ? (
                          <EyeOff size={11} />
                        ) : (
                          <Eye size={11} />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={t(
                          node.locked ? "editor.unlock" : "editor.lock",
                        )}
                        onClick={(e) => {
                          e.stopPropagation();
                          editor?.toggleLockNode?.(node.id);
                        }}
                        className={`flex size-5 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:text-neutral-100 ${
                          selected || node.locked ? "opacity-100" : "opacity-0"
                        }`}
                      >
                        {node.locked ? (
                          <Lock size={11} />
                        ) : (
                          <Unlock size={11} />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right column: Properties */}
        <div
          data-testid="mobile-edit-properties"
          className="col-span-7 flex min-h-0 flex-col"
        >
          <div className="flex h-7 shrink-0 items-center justify-between px-2.5">
            <span className="text-[10px] font-medium text-neutral-400">
              {t("mobile.edit.tabProps")}
            </span>
            {selectedNode ? (
              <span className="max-w-[120px] truncate text-[10px] text-neutral-400">
                {selectedNode.name || selectedNode.kind}
              </span>
            ) : null}
          </div>

          <div className="ui-scroll min-h-0 flex-1 overflow-y-auto px-2.5 pb-2.5">
            {selectedNode ? (
              <div className="flex flex-col gap-2">
                {/* 2x2 compact X/Y/W/H */}
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    {
                      key: "x",
                      label: "X",
                      value: Math.round(selectedNode.x || 0),
                    },
                    {
                      key: "y",
                      label: "Y",
                      value: Math.round(selectedNode.y || 0),
                    },
                    {
                      key: "width",
                      label: "W",
                      value: Math.round(selectedNode.width || 0),
                    },
                    {
                      key: "height",
                      label: "H",
                      value: Math.round(selectedNode.height || 0),
                    },
                  ].map((field) => (
                    <label
                      key={field.key}
                      className="flex h-7 items-center gap-1 rounded-lg bg-neutral-800 px-2 text-[10px]"
                    >
                      <span className="text-neutral-400">{field.label}</span>
                      <input
                        type="number"
                        value={field.value}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v))
                            updateSelected({ [field.key]: v });
                        }}
                        className="w-full min-w-0 bg-transparent text-right font-mono text-[10px] text-neutral-100 outline-none"
                      />
                    </label>
                  ))}
                </div>

                <div className="flex flex-col gap-0.5 rounded-lg bg-white/[0.04] px-2 py-1.5">
                  <span className="text-[10px] text-neutral-400">{t("mobile.edit.opacity")}</span>
                  <ScrubField
                    ariaLabel={t("mobile.edit.opacity")}
                    suffix="%"
                    min={0}
                    max={100}
                    value={Math.round((selectedNode.opacity ?? 1) * 100)}
                    onValueChange={(opacity) => editor?.updateNode?.(selectedNode.id, { opacity: opacity / 100 }, { commit: false })}
                    onCommit={() => editor?.commit?.()}
                    showRange
                  />
                </div>

                {/* Fill swatches */}
                <div className="flex flex-col gap-1.5 rounded-lg bg-white/[0.04] p-2">
                  <span className="text-[10px] text-neutral-400">
                    {t("mobile.edit.fill")}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={hex}
                        onClick={() => updateSelected({ fill: hex })}
                        className={`size-5 rounded-full transition-transform active:scale-95 ${
                          String(selectedNode.fill || "").toUpperCase() === hex
                            ? "ring-2 ring-[#a7ffd4]"
                            : ""
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                {/* Font size for text nodes */}
                {selectedNode.kind === "text" ? (
                  <label className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-2 py-1.5 text-[10px]">
                    <span className="text-neutral-400">
                      {t("mobile.edit.fontSize")}
                    </span>
                    <input
                      type="number"
                      min="8"
                      max="240"
                      value={Math.round(selectedNode.fontSize || 24)}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 8)
                          updateSelected({ fontSize: v });
                      }}
                      className="h-6 w-16 rounded-md bg-neutral-800 px-1.5 text-right font-mono text-neutral-100 outline-none"
                    />
                  </label>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col gap-1.5 rounded-lg bg-white/[0.04] p-2">
                <span className="text-[10px] text-neutral-400">
                  {t("mobile.edit.canvasBg")}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {QUICK_SWATCHES.slice(0, 6).map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={hex}
                      onClick={() => editor?.setBackgroundColor?.(hex)}
                      className={`size-5 rounded-full transition-transform active:scale-95 ${
                        String(backgroundColor || "").toUpperCase() === hex
                          ? "ring-2 ring-[#a7ffd4]"
                          : ""
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
