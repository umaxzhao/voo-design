import { useEffect, useState } from "react";

/** The latest SVG import skips, announced by the open/import entries. */
export function useImportWarnings() {
  const [warnings, setWarnings] = useState(null);
  useEffect(() => {
    const show = (event) => setWarnings(event.detail?.warnings ?? []);
    window.addEventListener("voo:import-warnings", show);
    return () => window.removeEventListener("voo:import-warnings", show);
  }, []);
  useEffect(() => {
    if (!warnings?.length) return undefined;
    const timer = setTimeout(() => setWarnings(null), 8000);
    return () => clearTimeout(timer);
  }, [warnings]);
  return warnings;
}

/** Welcome-page copy of the import notice, shown even when no editor is open. */
export function WelcomeImportNotice({ t, warnings }) {
  if (!warnings?.length) return null;
  return (
    <details
      data-testid="welcome-import-notice"
      className="mx-4 lg:mx-8 mt-3 rounded-xl bg-amber-400/10 px-4 py-2.5 text-xs text-amber-300"
    >
      <summary className="cursor-pointer">
        {t("editor.importWarning", { count: warnings.length })}
      </summary>
      <ul className="mt-1 flex flex-col gap-0.5 text-[11px] text-amber-200/80">
        {warnings.map((reason) => (
          <li key={reason}>{t(`editor.importWarningReason.${reason}`)}</li>
        ))}
      </ul>
    </details>
  );
}
