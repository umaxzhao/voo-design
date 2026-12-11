import PropTypes from "prop-types";
import { Diamond } from "lucide-react";
import { useI18n } from "../../use_i18n.js";
import { useMotionPlayhead } from "./motion_playhead.js";
import {
  changeMotionKeyframe,
  evaluateMotionTrack,
  getMotionTimeline,
} from "../../editor/scene-motion.js";
import EditorTooltip from "../editor_tooltip.jsx";

/**
 * Per-property keyframe diamond for the inspector. It keys the selected
 * object at the timeline playhead and stays visible only while that property
 * already has a frame there (otherwise it appears on field hover).
 */
export default function MotionKeyframeButton({ motionKey, property, className = "" }) {
  const { t } = useI18n();
  const time = useMotionPlayhead();
  const engine = motionKey?.engine;
  const node = motionKey?.node;
  if (!engine || !node?.id || !property) return null;
  const live = engine.getDocument?.() ?? engine.doc ?? null;
  const liveNode = live?.nodes?.find((item) => item.id === node.id) ?? node;
  const timeline = getMotionTimeline(live);
  const track = liveNode.animations?.find((entry) => entry.property === property);
  const at = track?.keyframes?.find(
    (frame) => Math.abs(frame.time - time) < 0.5 / timeline.fps,
  );
  const toggle = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!live || liveNode.locked) return;
    const frameTime = at?.time ?? Math.min(timeline.duration, Math.round(time * timeline.fps) / timeline.fps);
    const current =
      evaluateMotionTrack(track, time) ??
      liveNode[property] ??
      (property === "opacity" ? 1 : 0);
    const next = changeMotionKeyframe(
      { ...live, timeline },
      liveNode.id,
      property,
      frameTime,
      at ? null : current,
    );
    engine.setDoc(next, {
      name: t(at ? "editor.motion.removeKeyframe" : "editor.motion.addKeyframe"),
    });
  };
  return (
    <EditorTooltip title={t(at ? "editor.motion.removeKeyframe" : "editor.motion.addKeyframe")} className="shrink-0">
      <button
        type="button"
        data-testid={`motion-key-${property}`}
        aria-label={t(at ? "editor.motion.removeKeyframe" : "editor.motion.addKeyframe")}
        title={t(at ? "editor.motion.removeKeyframe" : "editor.motion.addKeyframe")}
        aria-pressed={Boolean(at)}
        onClick={toggle}
        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
          at
            ? "text-[#b2ffd6] hover:bg-[#b2ffd6]/15"
            : "text-neutral-400 opacity-0 hover:bg-white/10 hover:text-white group-hover/field:opacity-100 focus-visible:opacity-100"
        } ${className}`}
      >
        <Diamond size={9} fill={at ? "currentColor" : "none"} />
      </button>
    </EditorTooltip>
  );
}

MotionKeyframeButton.propTypes = {
  motionKey: PropTypes.shape({
    engine: PropTypes.object,
    node: PropTypes.object,
  }),
  property: PropTypes.string.isRequired,
  className: PropTypes.string,
};
