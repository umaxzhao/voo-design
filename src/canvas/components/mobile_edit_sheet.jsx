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
import { useI18n } from "../use_i18n.js";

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
  return [...nodes]
    .reverse()
    .map((node) => ({ node, depth: depthOf(node) }));
}

export default function MobileEditSheet() {
  const { t } = useI18n();
  const [tab, setTab] = useState("tools");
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
      {/* Compact native-style tab header with Undo / Redo */}
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 px-2.5">
        <div
          role="tablist"
          aria-label={t("mobile.edit.tabTools")}
          className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-0.5"
        >
          {[
            { id: "tools", label: t("mobile.edit.tabTools") },
            { id: "layers", label: t("mobile.edit.tabLayers") },
            { id: "props", label: t("mobile.edit.tabProps") },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`mobile-edit-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`h-7 rounded-lg px-3 text-[11px] font-medium outline-none transition-colors ${
                  active
                    ? "bg-white/[0.14] text-neutral-100"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={t("editor.undo")}
            title={t("editor.undo")}
            onClick={() => void editor?.undo?.()}
            className="flex size-8 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-100"
          >
            <Undo2 size={14} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            aria-label={t("editor.redo")}
            title={t("editor.redo")}
            onClick={() => void editor?.redo?.()}
            className="flex size-8 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-100"
          >
            <Redo2 size={14} strokeWidth={1.75} />
          </button>
        </div>
      </header>

      {/* Scrollable body */}
      <div className="ui-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-1">
        {tab === "tools" ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-4 gap-1.5">
              {MOBILE_TOOLS.map((item) => {
                const Icon = item.icon;
                const active = tool === item.id;
                const label = t(item.labelKey);
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`mobile-tool-${item.id}`}
                    aria-pressed={active}
                    onClick={() => {
                      editor?.setTool?.(item.id);
                      setSnap(readEditorSnapshot());
                    }}
                    className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2.5 text-[10px] outline-none transition-colors ${
                      active
                        ? "bg-white/[0.14] font-medium text-[#b2ffd6]"
                        : "bg-white/[0.04] text-neutral-300 hover:bg-white/[0.08] hover:text-neutral-100"
                    }`}
                  >
                    <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
                    <span className="max-w-full truncate px-1">{label}</span>
                  </button>
                );
              })}
            </div>

            {selectedNode ? (
              <div className="flex items-center justify-between gap-1.5 rounded-xl bg-white/[0.04] p-1.5">
                <button
                  type="button"
                  onClick={() => editor?.duplicateSelected?.()}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg py-2 text-[11px] text-neutral-200 transition-colors hover:bg-white/[0.08]"
                >
                  <Copy size={13} strokeWidth={1.6} />
                  <span>{t("editor.duplicate")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => editor?.toggleLockNode?.(selectedNode.id)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg py-2 text-[11px] text-neutral-200 transition-colors hover:bg-white/[0.08]"
                >
                  {selectedNode.locked ? (
                    <Unlock size={13} strokeWidth={1.6} />
                  ) : (
                    <Lock size={13} strokeWidth={1.6} />
                  )}
                  <span>
                    {t(selectedNode.locked ? "editor.unlock" : "editor.lock")}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateSelected({ visible: selectedNode.visible === false })
                  }
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg py-2 text-[11px] text-neutral-200 transition-colors hover:bg-white/[0.08]"
                >
                  {selectedNode.visible === false ? (
                    <Eye size={13} strokeWidth={1.6} />
                  ) : (
                    <EyeOff size={13} strokeWidth={1.6} />
                  )}
                  <span>
                    {t(
                      selectedNode.visible === false
                        ? "editor.show"
                        : "editor.hide",
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => editor?.deleteSelected?.()}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg py-2 text-[11px] text-rose-400 transition-colors hover:bg-rose-500/15"
                >
                  <Trash2 size={13} strokeWidth={1.6} />
                  <span>{t("editor.delete")}</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : tab === "layers" ? (
          displayLayers.length === 0 ? (
            <div className="flex h-full min-h-24 items-center justify-center text-xs text-neutral-400">
              {t("mobile.edit.noLayers")}
            </div>
          ) : (
            <div className="flex flex-col gap-1">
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
                    style={{ paddingLeft: 10 + Math.min(depth, 4) * 14 }}
                    className={`flex min-h-9 items-center gap-2 rounded-xl pr-2 text-xs transition-colors ${
                      selected
                        ? "bg-neutral-800 text-neutral-100"
                        : "bg-white/[0.03] text-neutral-300 hover:bg-white/[0.06]"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {node.name || node.kind}
                    </span>
                    <button
                      type="button"
                      aria-label={t(
                        node.visible === false ? "editor.show" : "editor.hide",
                      )}
                      onClick={(e) => {
                        e.stopPropagation();
                        editor?.updateNode?.(node.id, {
                          visible: node.visible === false,
                        });
                      }}
                      className="flex size-7 items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-100"
                    >
                      {node.visible === false ? (
                        <EyeOff size={13} />
                      ) : (
                        <Eye size={13} />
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
                      className="flex size-7 items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-100"
                    >
                      {node.locked ? <Lock size={13} /> : <Unlock size={13} />}
                    </button>
                  </div>
                );
              })}
            </div>
          )
        ) : selectedNode ? (
          <div className="flex flex-col gap-3">
            {/* Position & Size */}
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { key: "x", label: "X", value: Math.round(selectedNode.x || 0) },
                { key: "y", label: "Y", value: Math.round(selectedNode.y || 0) },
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
                  className="flex h-8 items-center gap-1.5 rounded-xl bg-neutral-800 px-2 text-[11px]"
                >
                  <span className="text-neutral-400">{field.label}</span>
                  <input
                    type="number"
                    value={field.value}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) updateSelected({ [field.key]: v });
                    }}
                    className="w-full min-w-0 bg-transparent text-right font-mono text-[11px] text-neutral-100 outline-none"
                  />
                </label>
              ))}
            </div>

            {/* Opacity */}
            <label className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2 text-[11px]">
              <span className="shrink-0 text-neutral-400">
                {t("mobile.edit.opacity")}
              </span>
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round((selectedNode.opacity ?? 1) * 100)}
                onChange={(e) =>
                  updateSelected({ opacity: Number(e.target.value) / 100 })
                }
                className="flex-1 accent-[#a7ffd4]"
              />
              <span className="w-9 text-right font-mono text-neutral-200">
                {Math.round((selectedNode.opacity ?? 1) * 100)}%
              </span>
            </label>

            {/* Fill swatches */}
            <div className="flex flex-col gap-1.5 rounded-xl bg-white/[0.04] p-2.5">
              <span className="text-[11px] text-neutral-400">
                {t("mobile.edit.fill")}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {QUICK_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={hex}
                    onClick={() => updateSelected({ fill: hex })}
                    className={`size-6 rounded-full transition-transform active:scale-95 ${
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
              <label className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-[11px]">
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
                  className="h-7 w-20 rounded-lg bg-neutral-800 px-2 text-right font-mono text-neutral-100 outline-none"
                />
              </label>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-2 rounded-xl bg-white/[0.04] p-3">
            <span className="text-[11px] text-neutral-400">
              {t("mobile.edit.canvasBg")}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {QUICK_SWATCHES.slice(0, 6).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={hex}
                  onClick={() => editor?.setBackgroundColor?.(hex)}
                  className={`size-7 rounded-full transition-transform active:scale-95 ${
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
    </section>
  );
}
