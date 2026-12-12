/**
 * Transform section: reference-point anchor, position (X/Y), dimension (W/H),
 * rotation, shear, horizontal/vertical flip, and corner radius.
 */
import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import { Contrast } from "lucide-react";
import ScrubField from "../scrub_field.jsx";
import MixedField from "./mixed_field.jsx";
import FlatSelect from "../flat_select.jsx";
import { normalizeAutoLayout } from "../../editor/scene_auto_layout.js";
import { commonValue, MIXED } from "../../editor/selection_values.js";
import { StaticSection } from "./property_section.jsx";
import {
  MAX_SHEAR_DEG,
} from "../../editor/scene_model_core.js";
import {
  IconFlipH,
  IconFlipV,
  IconRotateCw,
} from "../../icons.jsx";
import { useI18n } from "../../use_i18n.js";
import EditorTooltip from "../editor_tooltip.jsx";
import AnchorPointGrid from "./transform_anchor_grid.jsx";
import TransformDimensionBar from "./transform_dimension_bar.jsx";
import TransformRadiusControls from "./transform_radius_controls.jsx";
import MotionKeyframeButton from "./motion_keyframe_button.jsx";
import { dimensionFieldPatch, positionFieldPatchInFrame, positionPointInFrame } from "./transform-field-patches.js";
export { AnchorPointGrid, TransformDimensionBar, TransformRadiusControls };
/** Largest value the position/size fields accept — comfortably past any doc. */
const COORD_LIMIT = 99999;
/**
 * The always-visible block: region label, position, size and opacity.
 *
 * `lockRatio` lives here rather than in the panel shell, so the hook sits at
 * the top of the component that actually uses it instead of above the shell's
 * early returns.
 */
/** Figma-style rotate-90° icon: rounded diamond below a clockwise curved arrow. */
function RotateObjectIcon({ size = 15 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      data-rotate-object-icon="true"
    >
      <path
        d="M 4.5 5.4 A 4.2 4.2 0 0 1 11.4 4.7"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <path
        d="M 11.7 2.4 L 11.7 5.2 L 8.9 5.2"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="5.4"
        y="8"
        width="5.2"
        height="5.2"
        rx="1.1"
        transform="rotate(45 8 10.6)"
        stroke="currentColor"
        strokeWidth="1.35"
      />
    </svg>
  );
}

RotateObjectIcon.propTypes = { size: PropTypes.number };

export default function TransformSection({
  object,
  engine = null,
  showRadius = true,
  showDimensions = true,
  docSize: _docSize = null,
  isRegion = false,
  edit,
  editAndCommit,
  commitNow = undefined,
  selectedNodes = [],
  transformActions = null,
  parentLayout = null,
  parentNode = null,
  parentIsFrame = false,
  onRotate90 = null,
  positionAction = null,
  motionKey = null,
}) {
  const { t } = useI18n();
  const [lockRatioState, setLockRatioState] = useState({
    objectId: object.id,
    lockRatio: object.lockRatio ?? !object.isFrame,
  });
  const lockRatio =
    lockRatioState.objectId === object.id
      ? lockRatioState.lockRatio
      : (object.lockRatio ?? !object.isFrame);
  const setLockRatio = (nextLock) =>
    setLockRatioState({ objectId: object.id, lockRatio: nextLock });
  useEffect(() => {
    setLockRatioState({
      objectId: object.id,
      lockRatio: object.lockRatio ?? !object.isFrame,
    });
  }, [object.id, object.lockRatio, object.isFrame]);
  const [anchor, setAnchor] = useState("nw");
  /**
   * Common value for a transform field across the selection (plan 1.9).
   * Single selection falls back to the primary node's value; a multi
   * selection whose members disagree shows a dash instead of a number.
   */
  const multi = selectedNodes.length > 1;
  const common = (key, fallback) => {
    if (!multi) return { value: fallback, mixed: false };
    // Sparse/older nodes use the same effective defaults as the renderer.
    const value = commonValue(selectedNodes, key, key === "opacity" ? 1 : 0);
    return value === MIXED
      ? { value: null, mixed: true }
      : { value, mixed: false };
  };
  // A direct child of a Frame reports X/Y relative to that Frame, matching
  // Figma. Mixed selections from other parents keep document coordinates so
  // one field never silently describes different origins.
  const coordinateNodes = selectedNodes.length > 0 ? selectedNodes : [object];
  const coordinateFrame =
    parentIsFrame &&
    parentNode &&
    coordinateNodes.every((node) => node?.parentId === parentNode.id)
      ? parentNode
      : null;
  const positionOf = (node, axis) =>
    Math.round(positionPointInFrame(node, coordinateFrame, anchor)[axis]);
  const commonPosition = (axis) => {
    if (!multi) {
      return { value: positionOf(object, axis), mixed: false };
    }
    const values = selectedNodes.map((node) => positionOf(node, axis));
    return values.every((value) => value === values[0])
      ? { value: values[0], mixed: false }
      : { value: null, mixed: true };
  };
  const commonX = commonPosition("x");
  const commonY = commonPosition("y");
  const commonW = common("width", Math.round(object.width ?? 0));
  const commonH = common("height", Math.round(object.height ?? 0));
  const commonR = common("rotation", Math.round(object.rotation ?? 0));
  const commonOpacity = common("opacity", object.opacity ?? 1);
  const commonS = common("shear", Math.round(object.shear ?? 0));
  const commonCornerRadius = common("cornerRadius", object.cornerRadius);
  // X/Y report and edit the anchor's position, not always the top-left corner
  // — with the default "nw" anchor they are exactly the local x and y.
  // Input events can arrive before the inspector's next paint snapshot.
  const currentObject = () => engine?.getNode?.(object.id) ?? object;
  const editPosition = (axis, value) => {
    const current = currentObject();
    const frame =
      coordinateFrame && current?.parentId === coordinateFrame.id
        ? coordinateFrame
        : null;
    edit(positionFieldPatchInFrame(current, axis, value, anchor, frame));
  };
  const resizeTo = (axis, value) => {
    const patch = dimensionFieldPatch(currentObject(), axis, value, { anchor, lockRatio });
    if (patch) edit(patch);
  };
  return (
    <>
      <StaticSection
        title={t("editor.props.transform")}
        storageKey="transform"
        extra={
          <>
            {positionAction}
            {object?.id ? (
              <button
                type="button"
                data-testid="transform-reset"
                aria-label={t("editor.props.reset")}
                title={t("editor.props.reset")}
                onClick={() => {
                  edit({ x: 0, y: 0, rotation: 0, shear: 0, flipH: false, flipV: false });
                  commitNow?.();
                }}
                className="rounded-lg px-1.5 py-0.5 text-[10px] font-mono text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
              >
                {t("editor.props.reset")}
              </button>
            ) : null}
          </>
        }
      >
        <div data-transform-position className="flex items-start gap-2">
          {isRegion ? null : (
            <AnchorPointGrid
              value={anchor}
              onChange={setAnchor}
              label={t("editor.props.anchorPoint")}
            />
          )}
          <div className="min-w-0 flex-1 space-y-2.5">
            <div data-transform-position-fields className="grid grid-cols-2 gap-2">
              {commonX.mixed ? (
                <MixedField
                  label="X"
                  min={-COORD_LIMIT}
                  max={COORD_LIMIT}
                  ariaLabel="X"
                  onValueChange={(value) => editPosition("x", value)}
                  commitNow={commitNow}
                  trailing={<MotionKeyframeButton motionKey={motionKey} property="x" />}
                />
              ) : (
                <ScrubField
                  key={`${object.id}:x`}
                  prefix="X"
                  min={-COORD_LIMIT} max={COORD_LIMIT} value={commonX.value}
                  onValueChange={(value) => editPosition("x", value)} onCommit={commitNow}
                  ariaLabel="X" scrubHint={t("editor.props.dragToAdjust")}
                  trailing={<MotionKeyframeButton motionKey={motionKey} property="x" />}
                />
              )}
              {commonY.mixed ? (
                <MixedField
                  label="Y"
                  min={-COORD_LIMIT}
                  max={COORD_LIMIT}
                  ariaLabel="Y"
                  onValueChange={(value) => editPosition("y", value)}
                  commitNow={commitNow}
                  trailing={<MotionKeyframeButton motionKey={motionKey} property="y" />}
                />
              ) : (
                <ScrubField
                  key={`${object.id}:y`}
                  prefix="Y"
                  min={-COORD_LIMIT} max={COORD_LIMIT} value={commonY.value}
                  onValueChange={(value) => editPosition("y", value)} onCommit={commitNow}
                  ariaLabel="Y" scrubHint={t("editor.props.dragToAdjust")}
                  trailing={<MotionKeyframeButton motionKey={motionKey} property="y" />}
                />
              )}
            </div>
            {/* Keep editable W/H beside position for every transformable object. */}
            {showDimensions ? (
              <TransformDimensionBar
                commonW={commonW}
                commonH={commonH}
                lockRatio={lockRatio}
                setLockRatio={setLockRatio}
                resizeTo={resizeTo}
                edit={edit}
                commitNow={commitNow}
                motionKey={motionKey}
                t={t}
              />
            ) : null}
          </div>
        </div>
        {isRegion ? null : (
          <div data-transform-rotation className="flex items-center gap-2">
            <div data-transform-angle-fields className="grid min-w-0 flex-1 grid-cols-2 gap-2">
              {commonR.mixed ? (
                <MixedField
                  label="R"
                  suffix="°"
                  min={-180}
                  max={180}
                  ariaLabel={t("editor.props.rotation")}
                  onValueChange={(value) => edit({ rotation: value })}
                  commitNow={commitNow}
                />
              ) : (
                <ScrubField
                  prefix="R" suffix="°"
                  min={-180} max={180} value={commonR.value}
                  onValueChange={(value) => edit({ rotation: value })} onCommit={commitNow}
                  ariaLabel={t("editor.props.rotation")} scrubHint={t("editor.props.dragToAdjust")}
                />
              )}
              {commonS.mixed ? (
                <MixedField
                  label="S"
                  suffix="°"
                  min={-MAX_SHEAR_DEG}
                  max={MAX_SHEAR_DEG}
                  ariaLabel={t("editor.props.shear")}
                  onValueChange={(value) => edit({ shear: value })}
                  commitNow={commitNow}
                />
              ) : (
                <ScrubField
                  prefix="S" suffix="°" min={-MAX_SHEAR_DEG} max={MAX_SHEAR_DEG}
                  value={commonS.value} onValueChange={(value) => edit({ shear: value })}
                  onCommit={commitNow} ariaLabel={t("editor.props.shear")} scrubHint={t("editor.props.dragToAdjust")}
                />
              )}
            </div>
            {!commonR.mixed && !commonS.mixed ? (
              <div data-transform-rotation-keyframes className="flex items-center justify-end gap-1">
                <MotionKeyframeButton motionKey={motionKey} property="rotation" />
              </div>
            ) : null}
            <div data-transform-actions className="flex items-center gap-1 shrink-0">
              <EditorTooltip title={t("editor.props.rotate90")} side="top">
                <button
                  type="button"
                  disabled={Boolean(transformActions?.pending)}
                  onClick={() => onRotate90?.()}
                  aria-label={t("editor.props.rotate90")}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-800 text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 disabled:pointer-events-none disabled:opacity-40"
                >
                  <RotateObjectIcon size={15} />
                </button>
              </EditorTooltip>
              <EditorTooltip title={t("editor.props.flipH")} side="top">
                <button
                  type="button"
                  disabled={Boolean(transformActions?.pending)}
                  onClick={() => transformActions?.onTransform ? transformActions.onTransform("flipH") : editAndCommit({ flipH: !object.flipH })}
                  aria-label={t("editor.props.flipH")}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-800 text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 disabled:pointer-events-none disabled:opacity-40"
                >
                  <IconFlipH size={14} />
                </button>
              </EditorTooltip>
              <EditorTooltip title={t("editor.props.flipV")} side="top">
                <button
                  type="button"
                  disabled={Boolean(transformActions?.pending)}
                  onClick={() => transformActions?.onTransform ? transformActions.onTransform("flipV") : editAndCommit({ flipV: !object.flipV })}
                  aria-label={t("editor.props.flipV")}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-800 text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 disabled:pointer-events-none disabled:opacity-40"
                >
                  <IconFlipV size={14} />
                </button>
              </EditorTooltip>
            </div>
          </div>
        )}
        {/* Opacity and blend mode live in the Appearance section (Figma/Pen). */}
        {(() => {
          if (!showDimensions) return null;
          const isGroup = object.kind === "group";
          const frameLayout = isGroup ? normalizeAutoLayout(object.autoLayout) : null;
          const childOfLayout = Boolean(parentLayout) && !isGroup;
          if (!frameLayout && !childOfLayout) return null;
          const widthKey = frameLayout ? "widthMode" : "layoutWidth";
          const heightKey = frameLayout ? "heightMode" : "layoutHeight";
          const widthValue = frameLayout
            ? frameLayout.widthMode
            : object.layoutWidth ?? "fixed";
          const heightValue = frameLayout
            ? frameLayout.heightMode
            : object.layoutHeight ?? "fixed";
          const options = frameLayout
            ? ["fixed", "hug"]
            : ["fixed", "hug", "fill"];
          const commitMode = (key, value) => {
            if (frameLayout) {
              editAndCommit({
                autoLayout: { ...frameLayout, [key]: value },
              });
            } else {
              editAndCommit({ [key]: value });
            }
          };
          return (
            <div className="grid grid-cols-2 gap-2">
              {[
                ["width", widthKey, widthValue, t("editor.props.sizingWidth")],
                ["height", heightKey, heightValue, t("editor.props.sizingHeight")],
              ].map(([axis, key, value, label]) => (
                <FlatSelect
                  key={axis}
                  value={value}
                  onChange={(next) => commitMode(key, next)}
                  label={label}
                  options={options.map((option) => ({
                    value: option,
                    label: t(`editor.sizing.${option}`),
                  }))}
                  triggerClassName="!h-7 !w-full !rounded-xl !bg-neutral-800 !px-2 !text-[10px] !font-mono !uppercase !text-neutral-100 hover:!bg-neutral-800/80"
                  widthClass="w-full"
                />
              ))}
            </div>
          );
        })()}
        {showRadius && (object.kind === "rect" || object.isFrame || object.kind === "frame") ? (
          <TransformRadiusControls
            object={object}
            commonCornerRadius={commonCornerRadius}
            edit={edit}
            editAndCommit={editAndCommit}
            commitNow={commitNow}
            t={t}
          />
        ) : null}
        {(object.warpMesh || object.perspectiveCorners) && (
          <div>
            <button
              type="button"
              onClick={() => {
                editAndCommit({ warpMesh: null, perspectiveCorners: null });
              }}
              className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg bg-white/[0.06] text-[11px] text-neutral-300 transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
            >
              <span>{t("editor.transform.resetWarp")}</span>
            </button>
          </div>
        )}
      </StaticSection>
    </>
  );
}
TransformSection.propTypes = {
  engine: PropTypes.object,
  positionAction: PropTypes.node,
  onRotate90: PropTypes.func,
  object: PropTypes.object.isRequired,
  showRadius: PropTypes.bool,
  /** False when the Layout group owns the W/H fields (frames). */
  showDimensions: PropTypes.bool,
  docSize: PropTypes.shape({ width: PropTypes.number, height: PropTypes.number }),
  isRegion: PropTypes.bool,
  tool: PropTypes.string,
  edit: PropTypes.func.isRequired,
  editAndCommit: PropTypes.func.isRequired,
  commitNow: PropTypes.func,
  selectedNodes: PropTypes.array,
  parentNode: PropTypes.object,
  parentIsFrame: PropTypes.bool,
  transformActions: PropTypes.shape({ pending: PropTypes.bool, onTransform: PropTypes.func }),
  onMode: PropTypes.func,
  motionKey: PropTypes.shape({ engine: PropTypes.object, node: PropTypes.object }),
  maskActions: PropTypes.shape({
    busy: PropTypes.bool,
    supported: PropTypes.bool,
    hasMask: PropTypes.bool,
    onRemove: PropTypes.func,
    onClear: PropTypes.func,
  }),
};
