/**
 * One vocabulary for the state of a local model entry.
 *
 * The settings list, the install notices and the tests all read this map, so a
 * state cannot drift into a near-miss label ("downloaded" vs "ready" vs
 * "installed") in one language or one component.
 */

export const LOCAL_MODEL_STATE = Object.freeze({
  READY: "ready",
  DOWNLOADED: "downloaded",
  DOWNLOADABLE: "downloadable",
  DOWNLOADING: "downloading",
  MANUAL_PLACEMENT: "manual-placement",
  UNAVAILABLE: "unavailable",
  FAILED: "failed",
  SOURCE_CONFIGURABLE: "source-configurable",
});

/** The single i18n key for each state (present in both en and zh). */
export const LOCAL_MODEL_STATE_LABEL_KEY = Object.freeze({
  [LOCAL_MODEL_STATE.READY]: "localEngine.panel.ready",
  [LOCAL_MODEL_STATE.DOWNLOADED]: "localEngine.panel.downloaded",
  [LOCAL_MODEL_STATE.DOWNLOADABLE]: "localEngine.panel.downloadable",
  [LOCAL_MODEL_STATE.DOWNLOADING]: "localEngine.panel.downloading",
  [LOCAL_MODEL_STATE.MANUAL_PLACEMENT]: "localEngine.panel.manualPlacement",
  [LOCAL_MODEL_STATE.UNAVAILABLE]: "localEngine.panel.unavailable",
  [LOCAL_MODEL_STATE.FAILED]: "localEngine.panel.installFailedReason",
  [LOCAL_MODEL_STATE.SOURCE_CONFIGURABLE]: "localEngine.panel.sourceConfigurable",
});

/** True when the engine has a concrete source to download from. */
export function hasLocalModelInstallPlan(model) {
  return Boolean(
    model?.sourceUrl ||
      (model?.repo && Array.isArray(model?.files) && model.files.length > 0),
  );
}

/** Classifies one model snapshot entry into the shared state vocabulary. */
export function localModelStateOf(model) {
  const downloadStatus = model?.download?.status;
  if (downloadStatus === "downloading") return LOCAL_MODEL_STATE.DOWNLOADING;
  if (downloadStatus === "failed") return LOCAL_MODEL_STATE.FAILED;
  if (model?.installed) {
    if (model?.runtimeReady === false) return LOCAL_MODEL_STATE.UNAVAILABLE;
    return model?.tier === "bundled"
      ? LOCAL_MODEL_STATE.READY
      : LOCAL_MODEL_STATE.DOWNLOADED;
  }
  if (model?.configurableSource) return LOCAL_MODEL_STATE.SOURCE_CONFIGURABLE;
  if (!hasLocalModelInstallPlan(model)) return LOCAL_MODEL_STATE.MANUAL_PLACEMENT;
  return LOCAL_MODEL_STATE.DOWNLOADABLE;
}
