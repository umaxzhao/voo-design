/**
 * AI shot-list calls. The provider is injected so the split/regenerate
 * contract can be tested without a network model.
 */
import {
  buildSplitPrompt,
  normalizeShot,
  parseSplitReply,
} from "./storyboard_model.js";

export async function splitStoryboard({
  story,
  shotCount,
  totalSeconds,
  style = "",
  aspectRatio = "",
  complete,
}) {
  if (typeof complete !== "function") throw new TypeError("A text provider is required");
  const reply = await complete(
    buildSplitPrompt({ story, shotCount, totalSeconds, style, aspectRatio }),
  );
  return parseSplitReply(reply, { totalSeconds });
}

/** Rewrite one shot while preserving its id, review state and thumbnail. */
export async function regenerateStoryboardShot({ shot, complete }) {
  if (!shot) return null;
  if (typeof complete !== "function") throw new TypeError("A text provider is required");
  const story = [shot.action, shot.imagePrompt, shot.motionPrompt]
    .filter(Boolean)
    .join("\n");
  const reply = await complete(
    buildSplitPrompt({
      story,
      shotCount: 1,
      totalSeconds: shot.duration,
    }),
  );
  const [next] = parseSplitReply(reply, { totalSeconds: shot.duration });
  if (!next) return shot;
  return normalizeShot({
    ...next,
    id: shot.id,
    state: shot.state,
    thumbnail: shot.thumbnail,
    keyframeId: shot.keyframeId,
    keyframeSignature: shot.keyframeSignature,
  });
}
