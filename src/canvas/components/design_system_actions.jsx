import PropTypes from "prop-types";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../use_i18n.js";
import { MAX_DESIGN_SYSTEM_NAME_LENGTH } from "../editor/design_system_registry.js";
import { SETTINGS_INPUT_CLASS } from "./settings_section.jsx";

export const ACTION_CLASS =
  "min-h-9 rounded-lg bg-white/10 px-3.5 py-2 text-xs text-neutral-100 outline-none transition-colors hover:bg-white/[0.14] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 disabled:opacity-40";

const COMPACT_ACTION_CLASS =
  "inline-flex h-7 items-center rounded-lg px-2.5 text-[11px] font-medium outline-none transition-opacity hover:opacity-85 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 disabled:opacity-40";

const channel = (value) => {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const contrast = (a, b) => {
  const luminance = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Keep the design system's own text colour when it clears AA on the button; otherwise use black or white. */
export function readableActionText(background, preferred) {
  if (!background?.startsWith("#") || !preferred?.startsWith("#")) return preferred;
  if (contrast(preferred, background) >= 4.5) return preferred;
  return contrast("#000000", background) >= contrast("#ffffff", background) ? "#000000" : "#ffffff";
}

/** Inline name field shared by Rename; the draft resets whenever it remounts. */
function RenameRow({ initialName, onSubmit, onCancel }) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  return (
    <form
      className="flex min-w-0 flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(name);
      }}
    >
      <label className="flex min-w-0 flex-1 flex-col gap-2 text-xs text-neutral-300">
        {t("designSystems.nameLabel")}
        <input autoFocus maxLength={MAX_DESIGN_SYSTEM_NAME_LENGTH} className={SETTINGS_INPUT_CLASS} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button type="submit" className={ACTION_CLASS}>{t("designSystems.rename")}</button>
      <button type="button" className={ACTION_CLASS} onClick={onCancel}>{t("designSystems.cancel")}</button>
    </form>
  );
}

RenameRow.propTypes = {
  initialName: PropTypes.string.isRequired,
  onSubmit: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};

/** Use / Duplicate / Rename / Delete for the selected system. Rename and Delete are custom-only. */
export default function DesignSystemActions({
  system,
  name,
  canUse,
  renaming,
  confirmingDelete,
  onUse,
  onDuplicate,
  onRenameToggle,
  onRename,
  onDeleteToggle,
  onDelete,
  boardColors = null,
}) {
  const { t } = useI18n();
  const cancelRef = useRef(null);
  const deleteRef = useRef(null);
  const wasConfirming = useRef(false);
  const confirming = !system.builtIn && confirmingDelete;
  // The Delete button unmounts when the row swaps to Confirm/Cancel: move focus
  // into the row, and put it back on Delete when the row closes.
  useEffect(() => {
    if (confirming && !wasConfirming.current) cancelRef.current?.focus();
    if (!confirming && wasConfirming.current) deleteRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);
  if (renaming) {
    return <RenameRow initialName={name} onSubmit={onRename} onCancel={() => onRenameToggle(false)} />;
  }
  const compact = Boolean(boardColors);
  const btnClass = compact ? COMPACT_ACTION_CLASS : ACTION_CLASS;
  const primaryStyle = compact
    ? { backgroundColor: boardColors.primary, color: readableActionText(boardColors.primary, boardColors.primaryText) }
    : undefined;
  const secondaryStyle = compact
    ? { backgroundColor: boardColors.surfaceMuted, color: boardColors.text }
    : undefined;

  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="design-system-actions">
      <button type="button" onClick={onDuplicate} className={btnClass} style={secondaryStyle}>
        {t("designSystems.duplicate")}
      </button>
      <button type="button" disabled={!canUse} onClick={onUse} className={btnClass} style={primaryStyle}>
        {t("designSystems.use")}
      </button>
      {!system.builtIn && (
        <button data-testid="design-system-rename" type="button" onClick={() => onRenameToggle(true)} className={btnClass} style={secondaryStyle}>
          {t("designSystems.rename")}
        </button>
      )}
      {!system.builtIn && !confirmingDelete && (
        <button ref={deleteRef} type="button" onClick={() => onDeleteToggle(true)} className={btnClass} style={secondaryStyle}>
          {t("designSystems.delete")}
        </button>
      )}
      {!system.builtIn && confirmingDelete && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            // Cancel only this confirmation; the Settings drawer keeps its own Escape.
            event.preventDefault();
            event.stopPropagation();
            onDeleteToggle(false);
          }}
        >
          <button type="button" onClick={onDelete} className={btnClass} style={primaryStyle}>
            {t("designSystems.confirmDelete")}
          </button>
          <button ref={cancelRef} type="button" onClick={() => onDeleteToggle(false)} className={btnClass} style={secondaryStyle}>
            {t("designSystems.cancel")}
          </button>
        </div>
      )}
    </div>
  );
}

DesignSystemActions.propTypes = {
  system: PropTypes.shape({ builtIn: PropTypes.bool }).isRequired,
  name: PropTypes.string.isRequired,
  canUse: PropTypes.bool.isRequired,
  renaming: PropTypes.bool.isRequired,
  confirmingDelete: PropTypes.bool.isRequired,
  onUse: PropTypes.func.isRequired,
  onDuplicate: PropTypes.func.isRequired,
  onRenameToggle: PropTypes.func.isRequired,
  onRename: PropTypes.func.isRequired,
  onDeleteToggle: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  boardColors: PropTypes.shape({
    primary: PropTypes.string,
    primaryText: PropTypes.string,
    surfaceMuted: PropTypes.string,
    text: PropTypes.string,
  }),
};
