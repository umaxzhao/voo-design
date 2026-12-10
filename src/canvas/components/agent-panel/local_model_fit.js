import { estimateLocalLlmMemoryBytes } from "../../../shared/local_engine_contract.js";

/**
 * Fit labels for the local model picker.
 *
 * The engine chooses the smallest LLM that fits this machine's memory; the
 * picker shows each model's size and whether that choice would keep it or
 * substitute a smaller one.
 */

export function formatGigabytes(bytes) {
  const value = Number(bytes) || 0;
  return `${(value / 1e9).toFixed(1)} GB`;
}

/** Machine RAM is quoted in GiB ("24 GB" on a 24 GB Mac), like the hardware profile. */
export function formatMachineMemory(bytes) {
  const value = Number(bytes) || 0;
  return `${(value / 1024 ** 3).toFixed(1)} GB`;
}

export function computeLocalModelFit({ sizeBytes, totalMemoryBytes } = {}) {
  const size = Number(sizeBytes) || 0;
  const total = Number(totalMemoryBytes) || 0;
  const requiredBytes = estimateLocalLlmMemoryBytes(size);
  return {
    sizeBytes: size,
    requiredBytes,
    totalMemoryBytes: total,
    fits: !total || !size || requiredBytes <= total,
  };
}

/**
 * Fit metadata for one picker row. With a live engine snapshot this is the
 * measured candidate; without one it degrades to the static catalog size and
 * an explicit "fit unknown" note.
 */
export function localFitMetadata(model, snapshot) {
  const id = String(model?.id ?? "").replace(/^local::/, "");
  if (!snapshot) {
    return model?.sizeBytes ? { sizeBytes: model.sizeBytes, offline: true } : undefined;
  }
  const candidate = (snapshot.candidates || []).find((item) => item.modelId === id);
  if (!candidate) return undefined;
  return {
    ...candidate,
    totalMemoryBytes: snapshot.totalMemoryBytes,
  };
}

/**
 * One-line picker label: size, fit verdict, and the model that would run
 * instead when this one is too large.
 */
export function localModelFitText(
  fit,
  { modelId = null, plannedModelId = null, plannedModelLabel = "" } = {},
) {
  if (!fit?.sizeBytes) return "";
  const size = formatGigabytes(fit.sizeBytes);
  if (fit.installed === false) return `${size} · Not installed - size estimate from catalog`;
  if (fit.offline) return `${size} · Engine offline, fit unknown`;
  if (fit.fits) return `${size} · Fits`;
  const needed = formatGigabytes(fit.requiredBytes);
  const machine = fit.totalMemoryBytes ? formatMachineMemory(fit.totalMemoryBytes) : "unknown";
  const substitute =
    plannedModelId && plannedModelId !== modelId
      ? ` · Will use ${plannedModelLabel || plannedModelId}`
      : "";
  return `${size} · Too large (needs ${needed}, machine ${machine})${substitute}`;
}
