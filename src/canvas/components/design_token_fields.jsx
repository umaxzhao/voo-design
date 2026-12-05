import PropTypes from "prop-types";
import { useI18n } from "../use_i18n.js";
import { colorPickerValue, numberDraft } from "./design_token_controls.js";
import { tokenLabel, tokenPathLabel } from "./design_token_labels.js";

const GROUPS = ["colors", "typeScale", "spacing", "radius", "components"];
const NUMERIC_GROUPS = ["typeScale", "spacing", "radius"];
const LABEL_CLASS = "flex min-w-0 flex-col gap-1 text-[11px] text-neutral-400";
const COMPACT_INPUT_CLASS =
  "h-7 w-full min-w-0 rounded-lg bg-neutral-800 px-2 text-[11px] font-mono text-neutral-100 outline-none placeholder:text-neutral-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";
const TEXTAREA_CLASS =
  "w-full min-w-0 resize-y rounded-lg bg-neutral-800 px-2.5 py-2 text-[11px] font-mono leading-relaxed text-neutral-100 outline-none placeholder:text-neutral-400 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";

function gridClassForGroup(group) {
  if (group === "colors") return "grid min-w-0 grid-cols-2 sm:grid-cols-3 gap-2";
  if (NUMERIC_GROUPS.includes(group)) return "grid min-w-0 grid-cols-3 sm:grid-cols-6 gap-1.5";
  return "grid min-w-0 grid-cols-1 gap-2.5";
}

/** One recursive token control: colour, number, text or a nested group. */
function TokenControl({ value, path, label, kind, onChange }) {
  const { t } = useI18n();
  // Accessible name is the readable label; the raw token path stays as a description.
  const name = tokenPathLabel(path, t);
  const rawPath = path.join(" ");
  if (kind === "color") {
    return (
      <label className={LABEL_CLASS}>
        <span className="truncate">{label}</span>
        <span className="flex items-center gap-1.5">
          <input
            type="color"
            aria-label={`${name} ${t("designSystems.pickerSuffix")}`}
            aria-description={rawPath}
            value={colorPickerValue(value)}
            onChange={(e) => onChange(path, e.target.value)}
            className="h-7 w-7 shrink-0 cursor-pointer rounded-md bg-transparent"
          />
          <input
            aria-label={name}
            aria-description={rawPath}
            className={COMPACT_INPUT_CLASS}
            value={value}
            onChange={(e) => onChange(path, e.target.value)}
          />
        </span>
      </label>
    );
  }
  if (value && typeof value === "object") {
    return (
      <fieldset className="col-span-full grid min-w-0 grid-cols-2 sm:grid-cols-3 gap-2 rounded-xl bg-white/[0.03] p-2.5">
        <legend className="mb-1 text-[11px] font-medium text-neutral-300">{label}</legend>
        {Object.entries(value).map(([key, entry]) => (
          <TokenControl key={key} value={entry} path={[...path, key]} label={tokenLabel(key, t)} onChange={onChange} />
        ))}
      </fieldset>
    );
  }
  const numeric = kind === "number" || typeof value === "number";
  const scaleStep = path[0] === "typeScale" ? 0.1 : 1;
  return (
    <label className={LABEL_CLASS}>
      <span className="truncate">{label}</span>
      <input
        aria-label={name}
        aria-description={rawPath}
        type={numeric ? "number" : "text"}
        min={numeric ? (path[0] === "typeScale" ? 0.1 : 0) : undefined}
        step={numeric ? scaleStep : undefined}
        className={COMPACT_INPUT_CLASS}
        value={value ?? ""}
        onChange={(e) => onChange(path, numeric ? numberDraft(e.target.value) : e.target.value)}
      />
    </label>
  );
}

TokenControl.propTypes = {
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number, PropTypes.object]),
  path: PropTypes.arrayOf(PropTypes.string).isRequired,
  label: PropTypes.string.isRequired,
  kind: PropTypes.string,
  onChange: PropTypes.func.isRequired,
};

/** Compact token groups plus the markdown spec for one design system draft. */
export default function DesignTokenFields({ tokens, designMd, onTokenChange, onMarkdownChange }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-3.5" data-testid="design-token-panel">
      {GROUPS.map((group) => (
        <fieldset key={group} className={gridClassForGroup(group)}>
          <legend className="mb-1.5 text-[11px] font-medium text-neutral-200">{t(`designSystems.group.${group}`)}</legend>
          {Object.entries(tokens[group] || {}).map(([key, value]) => {
            const label = tokenPathLabel([group, key], t);
            const kind = group === "colors" ? "color" : NUMERIC_GROUPS.includes(group) ? "number" : undefined;
            return <TokenControl key={key} value={value} path={[group, key]} label={label} kind={kind} onChange={onTokenChange} />;
          })}
        </fieldset>
      ))}
      <label className={LABEL_CLASS}>
        <span className="font-medium text-neutral-200">{t("designSystems.markdownLabel")}</span>
        <textarea
          aria-label="designMd"
          spellCheck={false}
          rows={5}
          placeholder={t("designSystems.markdownPlaceholder")}
          className={TEXTAREA_CLASS}
          value={designMd}
          onChange={(e) => onMarkdownChange(e.target.value)}
        />
      </label>
      <p className="text-[11px] text-neutral-400">{t("designSystems.unitsHint")}</p>
    </div>
  );
}

DesignTokenFields.propTypes = {
  tokens: PropTypes.object.isRequired,
  designMd: PropTypes.string.isRequired,
  onTokenChange: PropTypes.func.isRequired,
  onMarkdownChange: PropTypes.func.isRequired,
};
