import { useSyncExternalStore } from "react";
import {
  getImportWarnings,
  subscribeImportWarnings,
} from "../import_warnings_store.js";

/** The shared SVG import skips, announced by the open/import entries. */
export function useImportWarnings() {
  return useSyncExternalStore(
    subscribeImportWarnings,
    getImportWarnings,
    getImportWarnings,
  );
}

/** Welcome-page copy of the import notice, shown even when no editor is open. */
export function WelcomeImportNotice({ t, notice }) {
  const items = notice?.items ?? [];
  const extra = notice?.extra ?? 0;
  if (!items.length) return null;
  return (
    <details
      data-testid="welcome-import-notice"
      className="mx-4 lg:mx-8 mt-3 rounded-xl bg-amber-400/10 px-4 py-2.5 text-xs text-amber-300"
    >
      <summary className="cursor-pointer">
        {t("editor.importWarning", { count: items.length + extra })}
      </summary>
      <ul className="mt-1 flex flex-col gap-0.5 text-[11px] text-amber-200/80">
        {items.map((item) => (
          <li key={`${item.reason}|${item.fileName}`}>
            {t(`editor.importWarningReason.${item.reason}`)}
            {item.fileName ? <span className="ml-1 opacity-60">{item.fileName}</span> : null}
          </li>
        ))}
        {extra > 0 ? <li>{t("editor.importWarningMore", { count: extra })}</li> : null}
      </ul>
    </details>
  );
}
