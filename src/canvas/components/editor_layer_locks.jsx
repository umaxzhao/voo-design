import { isGroupNode, isBooleanNode, NODE_KIND } from "../editor/scene_model.js";
import { IconTransparency, IconLock, IconUnlock } from "../icons.jsx";
import { layerPanelModelType } from "./editor_layers_contract.js";
import { layerRowType } from "./editor_layers_contract.js";
import EditorTooltip from "./editor_tooltip.jsx";
export default function EditorLayerLocks({
  model,
  row
}) {
  const {
    onToggleLockTransparency,
    t,
    onToggleLock,
    rowSelectedOf
  } = model;
  const {
    node: object,
    index
  } = row;
  const rowSelected = rowSelectedOf?.(object) ?? false;
  const grouped = isGroupNode(object) || isBooleanNode(object);
  const locked = Boolean(object.locked || object.lockTransparency || object.lockImagePixels || object.lockPosition);
  return <div
    className={`group/locks relative flex items-center shrink-0 px-0.5 rounded-lg transition-colors hover:bg-neutral-800/80 ${locked || rowSelected ? "visible" : "invisible group-hover/layer:visible"}`}
    data-no-drag
    onPointerDown={e => e.stopPropagation()}
  >
    {!grouped && object.kind === NODE_KIND.IMAGE ? <div
      className="absolute right-full mr-1 top-1/2 -translate-y-1/2 hidden group-hover/locks:flex items-center gap-0.5 rounded-lg bg-neutral-800 p-0.5 shadow-pop z-30"
    >
      {/* Photoshop-style "lock transparent pixels": painting may
       only mix colour into existing content. */}
      <EditorTooltip title={t(object.lockTransparency ? "editor.lockTransparency" : "editor.unlockTransparency")} className="`shrink-0">
        <button
          type="button"
          data-no-drag
          data-testid="layer-transparency-lock"
          onClick={() => onToggleLockTransparency(index)}
          aria-label={t(object.lockTransparency ? "editor.lockTransparency" : "editor.unlockTransparency")}
          title={t(object.lockTransparency ? "editor.lockTransparency" : "editor.unlockTransparency")}
          className={`shrink-0 p-1 rounded-md transition-colors ${object.lockTransparency ? "bg-neutral-700 text-white" : "text-neutral-400 hover:text-white hover:bg-neutral-700/50"}`}
        >
          <IconTransparency
            size={12}
          />
        </button>
      </EditorTooltip>
    </div> : null}
    <EditorTooltip title={t(object.locked ? "editor.unlock" : "editor.lock")} className="shrink-0">
      <button
        type="button"
        data-no-drag
        onClick={() => onToggleLock?.(index)}
        aria-label={t(object.locked ? "editor.unlock" : "editor.lock")}
        title={t(object.locked ? "editor.unlock" : "editor.lock")}
        className="-mx-1.5 flex h-7 w-7 shrink-0 items-center justify-center text-neutral-400 hover:text-neutral-100"
      >
        {locked ? <IconLock
          size={12}
          className="text-neutral-300"
        /> : <IconUnlock
          size={12}
          className={`transition-opacity ${rowSelected ? "opacity-100" : "opacity-0 group-hover/layer:opacity-100 group-hover/locks:opacity-100"}`}
        />}
      </button>
    </EditorTooltip>
  </div>;
}
if (import.meta.env.DEV) {
EditorLayerLocks.propTypes = {
  model: layerPanelModelType.isRequired,
  row: layerRowType.isRequired
};
}
