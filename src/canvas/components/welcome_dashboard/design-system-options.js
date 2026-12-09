import { DESIGN_SYSTEMS } from "../../design_systems.js";
import {
  DEFAULT_DESIGN_SYSTEM_ID,
  SIGNATURE_DESIGN_SYSTEM_IDS,
} from "./generation-options.js";

/**
 * The catalog-backed design-system helpers. Kept apart from
 * generation-options.js so the welcome screen renders with the light defaults
 * while this module waits until the picker actually opens.
 */

/** Picker options: automatic routing first, then the signature collection (plus any selected catalog style). */
export function designSystemOptions(t = (key) => key, selectedId = DEFAULT_DESIGN_SYSTEM_ID) {
  const options = [
    { id: DEFAULT_DESIGN_SYSTEM_ID, label: t("designSystem.auto"), description: "" },
    ...SIGNATURE_DESIGN_SYSTEM_IDS.filter((id) => DESIGN_SYSTEMS[id]).map((id) => ({
      id,
      label: t(DESIGN_SYSTEMS[id].labelKey),
      description: t(DESIGN_SYSTEMS[id].descriptionKey),
    })),
  ];
  if (
    selectedId &&
    selectedId !== DEFAULT_DESIGN_SYSTEM_ID &&
    !options.some((item) => item.id === selectedId) &&
    DESIGN_SYSTEMS[selectedId]
  ) {
    const picked = DESIGN_SYSTEMS[selectedId];
    options.splice(1, 0, {
      id: picked.id,
      label: picked.name || (picked.labelKey ? t(picked.labelKey) : picked.id),
      description: picked.taglineZh || picked.tagline || "",
    });
  }
  return options;
}

export function designSystemById(id) {
  if (!id || id === DEFAULT_DESIGN_SYSTEM_ID) return null;
  const system = DESIGN_SYSTEMS[id];
  if (!system) throw new Error(`unknown-design-system:${id}`);
  return system;
}
