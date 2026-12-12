import { useEffect, useReducer, useState } from "react";
import { useI18n } from "../../use_i18n.js";
import { InspectorGroup, InspectorRow } from "../inspector_primitives.jsx";
import { componentVariants, variantProperties, parseVariantName, matchVariantProperty, createVariantDocument, extendVariantProperties, switchVariantDocument } from "../../editor/component_variants.js";
import CustomSelect from "../custom_select.jsx";
import { useDesignStore } from "../../../store/design_store.js";
import EditorTooltip from "../editor_tooltip.jsx";

// Selected variant values sit on a purple wash, as selected rows do in the agent panel.
const FIELD_CLASS = "h-8 w-full min-w-0 rounded-xl bg-[#E5B2FF]/15 px-2 text-[11px] text-[#eed0ff] outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]";
const BUTTON_CLASS = "flex h-8 w-full items-center rounded-xl bg-[#222222] px-3 text-left text-[11px] text-neutral-200 transition-colors hover:bg-white/[0.08] disabled:opacity-40";

export default function VariantsSection({ engine, node = null, sourceDoc = null, isMainComponent = false }) {
  const { t } = useI18n();
  const [, refresh] = useReducer(value => value + 1, 0);
  const [axisName, setAxisName] = useState("");
  const [axisValues, setAxisValues] = useState("");
  const [axisError, setAxisError] = useState(null);
  useEffect(() => engine?.subscribeRender?.(refresh, { documentOnly: true }), [engine]);
  const host = engine?.getDocument?.();
  if (!host) return null;
  const source = node ? host.components?.[node.sourceCanvasId] ?? sourceDoc : host;
  if (!source || (!node && !isMainComponent && !source.isComponent && !source.variantGroupId)) return null;
  const variants = componentVariants(host, source);
  if (node && variants.length < 2) return null;
  const current = variants.find(doc => doc.canvasId === (node?.sourceCanvasId ?? host.canvasId)) ?? source;
  const properties = variantProperties(variants);
  // Variant edits happen on the master page's engine, while instances resolve
  // variants from the store's editorDoc snapshot. Publish the master document
  // after each edit so the instance's variant controls see the new set.
  const syncMasterToStore = document => {
    if (!document?.canvasId) return;
    const state = useDesignStore.getState();
    const pageNode = state.nodes.find(node => node.data?.editorDoc?.canvasId === document.canvasId);
    if (pageNode && pageNode.data?.editorDoc !== document) {
      state.updateNodeData(pageNode.id, { editorDoc: document });
    }
  };
  const switchTo = target => {
    if (target) engine.setDoc(switchVariantDocument({ ...engine.getDocument(), components: { ...engine.getDocument().components, ...Object.fromEntries(variants.map(doc => [doc.canvasId, doc])) } }, node.id, target), { name: t("editor.variants.change") });
  };
  return <InspectorGroup title={t("editor.variants.title")} testId="editor-variants-section">
    {node ? properties ? properties.map(({ key, values }) => <InspectorRow key={key} label={key}>
      <CustomSelect rootClassName="min-w-0 flex-1" className={FIELD_CLASS} aria-label={key} value={parseVariantName(current.variantName)?.[key] ?? ""} onChange={event => switchTo(matchVariantProperty(variants, current, key, event.target.value))}>
        {values.map(value => <option key={value} value={value} disabled={!matchVariantProperty(variants, current, key, value)}>{value}</option>)}
      </CustomSelect>
    </InspectorRow>) : <InspectorRow label={t("editor.variants.variant")}>
      <CustomSelect rootClassName="min-w-0 flex-1" className={FIELD_CLASS} aria-label={t("editor.variants.variant")} value={current.canvasId} onChange={event => switchTo(variants.find(doc => doc.canvasId === event.target.value))}>
        {variants.map(doc => <option key={doc.canvasId} value={doc.canvasId}>{doc.variantName ?? doc.name ?? t("editor.variants.default")}</option>)}
      </CustomSelect>
    </InspectorRow> : <>
      <InspectorRow label={t("editor.variants.set")}><span className="text-[11px] text-neutral-300">{source.name ?? source.variantGroupId ?? t("editor.variants.default")}</span></InspectorRow>
      {variants.map(doc => <InspectorRow key={doc.canvasId} label={doc.variantName ?? t("editor.variants.default")}><span className="text-[11px] text-neutral-300">{doc.name}</span></InspectorRow>)}
      <div className="flex flex-col gap-1 rounded-xl bg-[#1c1c1c] p-1.5">
        <span className="text-[9px] uppercase tracking-[0.14em] text-neutral-400">
          {t("editor.variants.properties")}
        </span>
        {properties?.length ? (
          properties.map(property => (
            <div key={property.key} className="flex items-center justify-between gap-2 text-[10px] font-mono text-neutral-300">
              <span className="truncate">{property.key}</span>
              <span className="shrink-0 text-neutral-400">{property.values.join(" · ")}</span>
            </div>
          ))
        ) : (
          <span className="text-[10px] leading-4 text-neutral-400">{t("editor.variants.noProperties")}</span>
        )}
        <div className="flex items-center gap-1.5">
          <input
            value={axisName}
            onChange={event => setAxisName(event.target.value)}
            placeholder={t("editor.variants.propertyName")}
            aria-label={t("editor.variants.propertyName")}
            className="h-6 min-w-0 flex-1 rounded-lg bg-[#222222] px-2 text-[10px] font-mono text-neutral-200 outline-none"
          />
          <input
            value={axisValues}
            onChange={event => setAxisValues(event.target.value)}
            placeholder={t("editor.variants.propertyValues")}
            aria-label={t("editor.variants.propertyValues")}
            className="h-6 min-w-0 flex-[1.4] rounded-lg bg-[#222222] px-2 text-[10px] font-mono text-neutral-200 outline-none"
          />
          <EditorTooltip title={t("editor.variants.addProperty")} className="shrink-0">
          <button
            type="button"
            aria-label={t("editor.variants.addProperty")}
            title={t("editor.variants.addProperty")}
            disabled={!axisName.trim() || !axisValues.trim()}
            onClick={() => {
              try {
                const values = axisValues.split(",").map(value => value.trim()).filter(Boolean);
                if (!values.length) throw new Error("empty");
                const existing = Object.fromEntries((properties ?? []).map(property => [property.key, property.values]));
                const next = extendVariantProperties(engine.getDocument(), current, { ...existing, [axisName.trim()]: values });
                engine.setDoc(next.document, { name: t("editor.variants.addProperty") });
                syncMasterToStore(next.document);
                setAxisName("");
                setAxisValues("");
                setAxisError(null);
              } catch (error) {
                setAxisError(error?.message ?? "invalid");
              }
            }}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30"
          >
            +
          </button>
          </EditorTooltip>
        </div>
        {axisError ? <span className="text-[9px] text-rose-400">{axisError}</span> : null}
        <label className="flex flex-col gap-1 pt-1">
          <span className="text-[9px] uppercase tracking-[0.14em] text-neutral-400">
            {t("editor.variants.description")}
          </span>
          <input
            defaultValue={source.description ?? ""}
            placeholder={t("editor.variants.descriptionPlaceholder")}
            aria-label={t("editor.variants.description")}
            onBlur={(event) => {
              const next = event.target.value.trim();
              if (next === (source.description ?? "")) return;
              const hostDoc = engine.getDocument();
              if (source.canvasId === hostDoc.canvasId) {
                engine.setDoc({ ...hostDoc, description: next }, { name: t("editor.variants.description") });
              } else {
                engine.setDoc({
                  ...hostDoc,
                  components: {
                    ...(hostDoc.components ?? {}),
                    [source.canvasId]: { ...source, description: next },
                  },
                }, { name: t("editor.variants.description") });
              }
            }}
            className="h-7 w-full rounded-lg bg-[#222222] px-2 text-[10px] font-mono text-neutral-200 outline-none placeholder:text-neutral-400"
          />
        </label>
        <button type="button" className={BUTTON_CLASS} onClick={() => {
          let index = 2;
          let name;
          do { name = properties ? Object.entries(parseVariantName(current.variantName)).map(([key, value], i) => `${key}=${i === 0 ? `${value} ${index}` : value}`).join(", ") : `${t("editor.variants.variant")} ${index}`; index++; } while (variants.some(doc => doc.variantName === name));
          const variantDocument = createVariantDocument(engine.getDocument(), engine.getDocument(), name);
          engine.setDoc(variantDocument, { name: t("editor.variants.add") });
          syncMasterToStore(variantDocument);
        }}>{t("editor.variants.add")}</button>
      </div>
    </>}
  </InspectorGroup>;
}
