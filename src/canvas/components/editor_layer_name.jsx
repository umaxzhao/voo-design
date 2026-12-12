import { useCallback } from "react";
import { componentTitle, isComponentSheet } from "./editor_layer_labels.js";
import { describeNode } from "../editor/scene_model.js";
import { handleLayerRenameKeyDown } from "./editor_layer_rename.js";
import { layerPanelModelType } from "./editor_layers_contract.js";
import { layerRowType } from "./editor_layers_contract.js";
export default function EditorLayerName({
  model,
  row
}) {
  const {
    renamingId,
    t,
    labels,
    cancelRenameRef,
    commitRename,
    pickRow,
    maskEdit,
    onEndMaskEdit,
    onOpenCanvasInstance,
    setRenamingId
  } = model;
  const {
    node: object,
    index
  } = row;
  // A stable callback ref focuses once when the input mounts. An inline ref
  // ran focus/select on every row render, which could pull focus back (or
  // reselect typed text) while the user was already typing elsewhere.
  const focusRenameInput = useCallback((node) => {
    if (!node) return;
    node.focus();
    node.select();
  }, []);
  return <>                                      {renamingId === object.id ? <input
      ref={focusRenameInput}
      defaultValue={typeof object.name === "string" ? object.name : ""}
      aria-label={t("editor.layer.rename")}
      placeholder={describeNode({
        ...object,
        name: undefined
      }, index, labels)}
      data-no-drag
      onPointerDown={event => event.stopPropagation()}
      // The list focuses itself on mousedown. Clicking inside the rename
      // field must not blur it on the first click.
      onMouseDown={event => event.stopPropagation()}
      onKeyDown={event => handleLayerRenameKeyDown(event, cancelRenameRef)}
      onBlur={event => commitRename(index, event.target.value)}
      className="min-w-0 flex-1 h-5 rounded-lg bg-neutral-800 px-1.5 py-0 text-left text-[11px] font-mono leading-5 text-neutral-100 outline-none"
    /> : <button
      type="button"
      onClick={event => {
        if (maskEdit?.nodeId === object.id) {
          onEndMaskEdit?.();
        }
        pickRow(object, index, event);
      }}
      onDoubleClick={(event) => {
        // Prevent the double-click from producing a text selection on the
        // button label and from bubbling up to list-level handlers that
        // could steal focus before the rename input mounts.
        event.preventDefault();
        event.stopPropagation();
        if (object.kind === "canvasInstance") {
          onOpenCanvasInstance?.(object.sourceCanvasId);
          return;
        }
        cancelRenameRef.current = false;
        setRenamingId(object.id);
      }}
      title={t("editor.layer.rename")}
      className={`flex min-w-0 flex-1 items-center gap-1.5 h-5 overflow-x-auto whitespace-nowrap text-left text-[11px] font-mono leading-5 no-scrollbar ${object.visible ? "text-neutral-200" : "text-neutral-500"}`}
    >
      <span
        className={`w-max min-w-full whitespace-nowrap ${object.kind === "canvasInstance" || isComponentSheet(object) ? "text-[#e5b2ff]" : ""}`}
      >
        {isComponentSheet(object) ? componentTitle(describeNode(object, index, labels)) : describeNode(object, index, labels)}
      </span>
    </button>}</>;
}
if (import.meta.env.DEV) {
EditorLayerName.propTypes = {
  model: layerPanelModelType.isRequired,
  row: layerRowType.isRequired
};
}
