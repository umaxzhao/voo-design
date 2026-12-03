import { useCallback, useEffect, useRef } from "react";
import { SCRUB_CLICK_THRESHOLD_PX, scrubValue } from "../editor/scrub_math.js";

/**
 * Figma-style drag-to-scrub for numeric fields.
 *
 * Spread the returned handlers onto the drag handle (a label prefix or value
 * chip). A horizontal drag past SCRUB_CLICK_THRESHOLD_PX scrubs the value
 * through `onScrub` (same live-edit path as typing); releasing the drag fires
 * `onScrubEnd`, which the property panel uses to land one history snapshot per
 * gesture. A shorter gesture fires `onTap`, which is how click-to-focus /
 * click-to-edit keeps working on the same spot.
 *
 * The handle is expected to be non-focusable decoration — keyboard users drive
 * the real input next to it, so nothing here needs key handling.
 */
export function useScrubDrag({
  value,
  step,
  min,
  max,
  snapStepOnShift = null,
  getStartValue,
  onScrubCancel,
  onScrub,
  onTap,
  onScrubStart,
  onScrubEnd,
}) {
  const dragRef = useRef(null);
  const latestRef = useRef({
    value,
    step,
    min,
    max,
    snapStepOnShift,
    getStartValue,
    onScrubCancel,
    onScrub,
    onTap,
    onScrubStart,
    onScrubEnd,
  });

  useEffect(() => {
    latestRef.current = {
      value,
      step,
      min,
      max,
      snapStepOnShift,
      getStartValue,
      onScrubCancel,
      onScrub,
      onTap,
      onScrubStart,
      onScrubEnd,
    };
  });

  const finish = useCallback((cancelled) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    drag.removeListeners();
    if (drag.moved) {
      document.body.style.cursor = drag.previousCursor;
      if (cancelled && latestRef.current.onScrubCancel) {
        latestRef.current.onScrubCancel(drag.base);
      } else {
        latestRef.current.onScrubEnd?.();
      }
    } else if (!cancelled) {
      latestRef.current.onTap?.();
    }
  }, []);

  // Unmounting mid-scrub (selection cleared, section folded) must not leave
  // the body cursor stuck on ew-resize.
  useEffect(
    () => () => {
      dragRef.current?.removeListeners();
      if (dragRef.current?.moved) {
        document.body.style.cursor = dragRef.current.previousCursor;
      }
      dragRef.current = null;
    },
    [],
  );

  const onPointerDown = useCallback((event) => {
    if (event.button !== 0 || event.isPrimary === false || dragRef.current) return;
    // Keep native focus, caret and double-click selection on editable numbers.
    if (event.currentTarget.tagName !== "INPUT") event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const cancel = () => finish(true);
    const escape = (keyEvent) => {
      if (keyEvent.key === "Escape" && dragRef.current?.moved) {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        cancel();
      }
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape, true);
    dragRef.current = {
      pointerId: event.pointerId,
      removeListeners() {
        window.removeEventListener("blur", cancel);
        window.removeEventListener("keydown", escape, true);
      },
      startX: event.clientX,
      base: latestRef.current.getStartValue?.(event) ?? latestRef.current.value,
      moved: false,
      previousCursor: document.body.style.cursor,
    };
  }, [finish]);

  const onPointerMove = useCallback((event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaPx = event.clientX - drag.startX;
    if (!drag.moved && Math.abs(deltaPx) < SCRUB_CLICK_THRESHOLD_PX) return;
    if (!drag.moved) {
      drag.moved = true;
      document.body.style.cursor = "ew-resize";
      latestRef.current.onScrubStart?.();
    }
    const { step, min, max, snapStepOnShift, onScrub } = latestRef.current;
    onScrub(
      scrubValue(drag.base, deltaPx, {
        step,
        min,
        max,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        snapStepOnShift,
      }),
    );
  }, []);

  const onDragStart = useCallback((event) => {
    // Chromium can start dragging the selected digits and cancel pointer capture mid-scrub.
    if (dragRef.current && event.currentTarget.tagName === "INPUT") event.preventDefault();
  }, []);

  const onPointerUp = useCallback((event) => {
    if (dragRef.current?.pointerId === event.pointerId) finish(false);
  }, [finish]);
  const onPointerCancel = useCallback((event) => {
    if (dragRef.current?.pointerId === event.pointerId) finish(true);
  }, [finish]);

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture: onPointerCancel, onDragStart };
}
