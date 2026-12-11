import PropTypes from "prop-types";
import { useI18n } from "../../use_i18n.js";
import {
  MATERIAL_MATH_OPS,
  MATERIAL_NODE_TYPES,
  normalizeMaterialGraph,
  validateMaterialGraph,
} from "../../editor/material_graph.js";

const FIELD =
  "h-6 min-w-0 rounded-md bg-neutral-900 px-1.5 text-[10px] text-neutral-100 outline-none focus:ring-1 focus:ring-[#a7ffd4]/60";

export const DEFAULT_MATERIAL_GRAPH = Object.freeze({
  nodes: [
    { id: "surface", type: "texture" },
    { id: "tint", type: "color", value: "#ffffff" },
    { id: "blend", type: "math", op: "multiply", inputs: ["surface", "tint"] },
  ],
  output: "blend",
});

/** Compact list-and-select editor for the small material DAG. */
export default function MaterialGraphEditor({ graph, onChange }) {
  const { t } = useI18n();
  const value = normalizeMaterialGraph(graph);
  const validation = validateMaterialGraph(value);  if (!value) {
    return (
      <button
        type="button"
        data-testid="material-graph-add"
        onClick={() => onChange?.(normalizeMaterialGraph(DEFAULT_MATERIAL_GRAPH))}
        className="flex h-7 w-full items-center justify-center rounded-lg bg-white/[0.06] text-[10px] text-neutral-300 hover:bg-white/[0.12] hover:text-white"
      >
        {t("editor.materialGraph.add")}
      </button>
    );
  }
  const patch = (next) => onChange?.(normalizeMaterialGraph(next));
  const updateNode = (id, nodePatch) =>
    patch({
      ...value,
      nodes: value.nodes.map((node) => (node.id === id ? { ...node, ...nodePatch } : node)),
    });
  const removeNode = (id) =>
    patch({
      ...value,
      nodes: value.nodes.filter((node) => node.id !== id),
      output: value.output === id ? value.nodes.find((node) => node.id !== id)?.id ?? null : value.output,
    });
  const addNode = () => {
    const id = `node-${value.nodes.length + 1}`;
    patch({ ...value, nodes: [...value.nodes, { id, type: "color", value: "#ffffff" }] });
  };
  return (
    <div data-testid="material-graph-editor" className="flex flex-col gap-1 rounded-lg bg-white/[0.03] p-1.5">
      <div className="flex items-center gap-1 text-[9px] text-neutral-500">
        <span>{t("editor.materialGraph.output")}</span>
        <select
          value={value.output ?? ""}
          aria-label={t("editor.materialGraph.output")}
          onChange={(event) => patch({ ...value, output: event.currentTarget.value || null })}
          className={`${FIELD} flex-1`}
        >
          {value.nodes.map((node) => <option key={node.id} value={node.id}>{node.id}</option>)}
        </select>
        <button type="button" onClick={addNode} className="h-6 rounded-md bg-white/[0.06] px-1.5 text-neutral-300 hover:bg-white/[0.12] hover:text-white">+</button>
        <button type="button" onClick={() => onChange?.(null)} className="h-6 rounded-md px-1.5 text-neutral-500 hover:bg-white/10 hover:text-rose-300">×</button>
      </div>
      {!validation.ok ? (
        <div role="alert" data-testid="material-graph-errors" className="rounded-md bg-rose-500/10 px-1.5 py-1 text-[9px] leading-snug text-rose-300">
          {validation.errors
            .map((error) =>
              t(`editor.materialGraph.error.${error.code}`, error.nodeId ? { node: error.nodeId } : undefined),
            )
            .join(" · ")}
        </div>
      ) : null}
      {value.nodes.map((node) => (
        <div key={node.id} className={`flex items-center gap-1 rounded-md bg-neutral-900/60 p-1 ${validation.errors.some((error) => error.nodeId === node.id) ? "ring-1 ring-rose-500/50" : ""}`}>
          <span className="w-14 shrink-0 truncate font-mono text-[9px] text-neutral-500">{node.id}</span>
          <select
            value={node.type}
            aria-label={`${node.id} type`}
            onChange={(event) => updateNode(node.id, { type: event.currentTarget.value })}
            className={`${FIELD} w-20`}
          >
            {MATERIAL_NODE_TYPES.map((type) => <option key={type} value={type}>{t(`editor.materialGraph.type.${type}`)}</option>)}
          </select>
          {node.type === "color" ? (
            <input
              type="color"
              value={node.value}
              aria-label={`${node.id} color`}
              onChange={(event) => updateNode(node.id, { value: event.currentTarget.value })}
              className="h-6 w-7 shrink-0 rounded-md bg-neutral-900 p-0.5"
            />
          ) : null}
          {node.type === "math" ? (
            <>
              <select
                value={node.op}
                aria-label={`${node.id} operation`}
                onChange={(event) => updateNode(node.id, { op: event.currentTarget.value })}
                className={`${FIELD} w-16`}
              >
                {MATERIAL_MATH_OPS.map((op) => <option key={op} value={op}>{op}</option>)}
              </select>
              {(node.inputs ?? []).map((input, index) => (
                <select
                  key={index}
                  value={input ?? ""}
                  aria-label={`${node.id} input ${index + 1}`}
                  onChange={(event) => {
                    const inputs = [...(node.inputs ?? [])];
                    inputs[index] = event.currentTarget.value || null;
                    updateNode(node.id, { inputs });
                  }}
                  className={`${FIELD} min-w-0 flex-1`}
                >
                  <option value="">-</option>
                  {value.nodes.filter((entry) => entry.id !== node.id).map((entry) => <option key={entry.id} value={entry.id}>{entry.id}</option>)}
                </select>
              ))}
            </>
          ) : null}
          <button type="button" onClick={() => removeNode(node.id)} aria-label={`${t("editor.materialGraph.remove")} ${node.id}`} className="ml-auto h-6 w-5 shrink-0 rounded-md text-neutral-500 hover:bg-white/10 hover:text-rose-300">×</button>
        </div>
      ))}
    </div>
  );
}

MaterialGraphEditor.propTypes = {
  graph: PropTypes.object,
  onChange: PropTypes.func,
};
