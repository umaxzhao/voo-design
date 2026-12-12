/**
 * SRT sidecar generated from the same shot order, trim and transition plan as
 * the final MP4. Captions keep their authored language and line breaks.
 */
import { planStoryboardSegments } from "./storyboard_assembly.js";
import { subtitleRange } from "./storyboard_model.js";

export function formatSrtTime(seconds) {
  const total = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const secs = Math.floor((total % 60_000) / 1000);
  const millis = total % 1000;
  const pad = (value, length = 2) => String(value).padStart(length, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)},${pad(millis, 3)}`;
}

/** One cue per captioned shot, in current order, with transition-aware timing. */
export function buildStoryboardSrt(shots, { fps = 30 } = {}) {
  const plan = planStoryboardSegments(shots, fps);
  const cues = [];
  plan.shots.forEach((shot, index) => {
    const text = String(shot?.captionText ?? "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.trimEnd())
      .join("\n")
      .trim();
    if (!text) return;
    const range = subtitleRange(shot);
    const start = plan.starts[index] / plan.rate + range.start;
    const end = plan.starts[index] / plan.rate + range.end;
    if (!(end > start)) return;
    const key = `${start.toFixed(3)}:${end.toFixed(3)}:${text}`;
    if (cues.some((cue) => cue.key === key)) return;
    cues.push({
      key,
      index: cues.length + 1,
      start,
      end,
      text,
    });
  });
  return cues
    .map(
      (cue) =>
        `${cue.index}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.text}`,
    )
    .join("\n\n")
    .concat(cues.length ? "\n" : "");
}
