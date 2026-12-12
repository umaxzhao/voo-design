import { useCallback, useEffect, useState } from "react";
import { QWEN_SVG_ENABLED_KEY } from "../../../shared/qwen_svg_local.js";
import { getSetting, onSettingChange } from "../../../shared/settings.js";

/** Reads the experimental switch reactively so menus hide/show without a reload. */
export function useQwenSvgEnabled() {
  const [enabled, setEnabled] = useState(() => getSetting(QWEN_SVG_ENABLED_KEY) === true);
  useEffect(() => {
    setEnabled(getSetting(QWEN_SVG_ENABLED_KEY) === true);
    return onSettingChange(QWEN_SVG_ENABLED_KEY, (value) => setEnabled(value === true));
  }, []);
  return enabled;
}

/** Maps a Qwen-SVG failure to a readable editor hint key. */
export function qwenSvgErrorHint(error) {
  switch (error?.code) {
    case "qwenSvgModelNotAvailable":
      return "editor.qwenSvg.modelUnavailable";
    case "qwenSvgDisabled":
      return "editor.qwenSvg.disabled";
    case "qwenSvgInvalid":
      return "editor.qwenSvg.invalid";
    default:
      return "editor.qwenSvg.failed";
  }
}

/**
 * Runs the experimental generation entry and surfaces its outcome through the
 * editor's region hint (the same toast used by the other vector commands).
 * `generate` is injectable so the error path is testable without weights.
 */
export async function runQwenSvgPrompt({
  engine,
  prompt,
  x,
  y,
  width,
  height,
  signal,
  generate,
}) {
  engine?.setRegionHint?.("editor.qwenSvg.working");
  try {
    const generator = generate ?? (await import("../../agent/qwen_svg.js")).generateQwenSvgArtwork;
    const art = await generator({ prompt, editor: engine, x, y, width, height, signal });
    engine?.setRegionHint?.("editor.qwenSvg.done");
    return { ok: true, art };
  } catch (error) {
    engine?.setRegionHint?.(qwenSvgErrorHint(error), "error");
    return { ok: false, error };
  }
}

export function useQwenSvgCommand(engine) {
  return useCallback((options) => runQwenSvgPrompt({ engine, ...options }), [engine]);
}
