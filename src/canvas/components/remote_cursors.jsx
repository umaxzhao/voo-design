import { useRef } from "react";
import PropTypes from "prop-types";
import { useCollabState } from "../collab/use_collab.js";
import { STATUS } from "../collab/session.js";
import { useDesignStore } from "../../store/design_store.js";
import { useI18n } from "../use_i18n.js";
import { IconCursor, ICON_STROKE_WIDTH } from "../icons.jsx";
import { useCameraPanTransform } from "./editor_hooks/use_camera_pan_transform.js";

/**
 * Remote collaborators' live cursors, projected over the canvas.
 *
 * Positions arrive in canvas coordinate space and are projected to screen
 * coordinates using the editor camera's zoom and pan offsets.
 */
export default function RemoteCursors({
  zoom: propZoom,
  panX: propPanX,
  panY: propPanY,
  state: propState,
}) {
  const { t } = useI18n();
  const liveCollabState = useCollabState();
  const collab = propState ?? liveCollabState;

  const peers = (collab?.peers ?? []).filter(
    (peer) => !peer.self && peer.cursor,
  );
  const live = collab?.status !== STATUS.OFF && peers.length > 0;
  // Pan is applied to the layer element itself, so a camera move never
  // rebuilds the cursor list. Zoom still renders normally (it resizes pins).
  const panControlled = propPanX !== undefined || propPanY !== undefined;
  // A number selector only re-renders when the zoom itself changes, never on
  // pan; the pan layer below follows the camera through its own subscription.
  const zoom = useDesignStore((s) => s.editorCamera?.zoom ?? 1);
  // Explicit pan props keep the old fully controlled behaviour for harnesses;
  // production leaves pan to the transform layer.
  const controlledCamera = useDesignStore((s) =>
    panControlled ? s.editorCamera : null,
  );
  const viewZoom = propZoom ?? zoom;
  const viewX = propPanX ?? controlledCamera?.panX ?? 0;
  const viewY = propPanY ?? controlledCamera?.panY ?? 0;
  const panLayerRef = useRef(null);
  useCameraPanTransform(panLayerRef, live && !panControlled);

  if (!live) return null;

  return (
    <div
      data-testid="remote-cursors-layer"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      <div ref={panLayerRef} className="absolute inset-0 will-change-transform">
        {peers.map((peer) => (
          <div
            key={peer.peerId}
            data-testid={`remote-cursor-${peer.peerId}`}
            className="absolute flex items-start gap-1 will-change-transform"
            style={{
              left: peer.cursor.x * viewZoom + viewX,
              top: peer.cursor.y * viewZoom + viewY,
            }}
          >
            <IconCursor
              size={15}
              className="shrink-0"
              aria-hidden="true"
              color={peer.colour}
              fill={peer.colour}
              strokeWidth={ICON_STROKE_WIDTH}
            />
            <span
              className="mt-[2px] max-w-[140px] truncate bg-transparent px-1 py-0.5 text-[10px] font-semibold leading-none"
              style={{ color: peer.colour }}
            >
              {peer.name || t("collab.anonymous")}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

RemoteCursors.propTypes = {
  zoom: PropTypes.number,
  panX: PropTypes.number,
  panY: PropTypes.number,
  state: PropTypes.shape({
    status: PropTypes.string,
    peers: PropTypes.array,
  }),
};
