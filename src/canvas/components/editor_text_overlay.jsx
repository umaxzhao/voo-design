import { useI18n } from "../use_i18n.js";
import { isFigmaFontAvailable } from "../figma/figma-text.js";
import PropTypes from "prop-types";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LINE_HEIGHT_RATIO } from "../editor/scene_model_core.js";
import { textOverlayMaxHeight, textOverlayShift } from "../editor/text_overlay_visibility.js";
import { createUnmountGuard } from "./agent-panel/unmount_guard.js";

/**
 * The text caret, as a real `<textarea>` laid over the canvas.
 *
 * Drawing a caret and a selection onto the canvas would mean reimplementing
 * text input — including IME composition, which matters as soon as anyone
 * types Chinese. Instead the node is hidden from the canvas while a textarea
 * sits exactly where it was drawn, styled to match, so the browser handles
 * carets, selection, clipboard and composition and the visual is unchanged.
 */
export default function EditorTextOverlay({
  node,
  viewport,
  onCommit,
  onUpdate,
}) {
  const { t } = useI18n();
  // Match the actual first face exactly: "Interstate" must not match "Inter".
  const family = node.fontFamily?.split(",")[0].trim().replace(/^['"]|['"]$/g, "") || node.figmaFont?.family;
  const genericFamily = /^(sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace)$/i.test(family ?? "");
  const missingFont = family && !genericFamily && !isFigmaFontAvailable(family);
  const ref = useRef(null);
  const [value, setValue] = useState(node.text ?? "");
  /** Shift applied to keep the editor above an on-screen keyboard. */
  const [keyboard, setKeyboard] = useState({ shift: 0, visibleTop: 0, visibleBottom: 0 });
  const shiftRef = useRef(0);
  /** The live value, so the blur handler cannot commit a stale one. */
  const valueRef = useRef(value);
  valueRef.current = value;
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const committedRef = useRef(false);
  const finishEdit = () => {
    if (committedRef.current) return;
    committedRef.current = true;
    commitRef.current(valueRef.current);
  };
  const unmountGuardRef = useRef(null);
  if (!unmountGuardRef.current) {
    unmountGuardRef.current = createUnmountGuard(() => {
      if (valueRef.current !== "") finishEdit();
    });
  }

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    element.select();
    element.scrollTop = 0;
    element.scrollLeft = 0;
  }, []);

  // Mobile browsers shrink only the visual viewport when the on-screen
  // keyboard opens. Keep the textarea (and therefore the caret) inside it.
  useEffect(() => {
    const element = ref.current;
    const visual = typeof window !== "undefined" ? window.visualViewport : null;
    if (!element || !visual) return undefined;
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        // The rect already contains the current shift; measure from the node.
        const top = rect.top + shiftRef.current;
        const bottom = rect.bottom + shiftRef.current;
        const visibleTop = visual.offsetTop;
        const visibleBottom = visual.offsetTop + visual.height;
        const shift = textOverlayShift({ top, bottom, visibleTop, visibleBottom });
        shiftRef.current = shift;
        setKeyboard((previous) =>
          previous.shift === shift && previous.visibleTop === visibleTop && previous.visibleBottom === visibleBottom
            ? previous
            : { shift, visibleTop, visibleBottom },
        );
      });
    };
    sync();
    visual.addEventListener("resize", sync);
    visual.addEventListener("scroll", sync);
    window.addEventListener("resize", sync);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(sync) : null;
    observer?.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      visual.removeEventListener("resize", sync);
      visual.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      observer?.disconnect();
    };
  }, []);

  // StrictMode's simulated unmount must not close a just-opened editor.
  // A real unmount still commits once; empty drafts finish through blur.
  useEffect(() => {
    const guard = unmountGuardRef.current;
    guard.mount();
    return () => guard.unmount();
  }, []);

  const fontSize = node.fontSize * viewport.zoom;
  const lineHeight = node.lineHeight ?? LINE_HEIGHT_RATIO;
  const rotation = node.rotation ?? 0;
  const shear = node.shear ?? 0;
  const fixedBox = (node.boxWidth ?? 0) > 0;
  const vertical = node.direction === "vertical";

  return (
    <>
      {missingFont ? (
        <div
          role="status"
          className="absolute z-20 rounded-lg bg-neutral-900 px-2 py-0.5 text-[11px] text-neutral-200 shadow-pop"
          style={{
            left: Math.max(0, node.x * viewport.zoom + viewport.panX),
            top: Math.max(0, node.y * viewport.zoom + viewport.panY - 32 - keyboard.shift),
            pointerEvents: "none",
          }}
        >
          {t("textEdit.missingFont", { family })}
        </div>
      ) : null}
      <textarea
        data-canvas-text-overlay="true"
        aria-label={node.name || "Text"}
        aria-description={missingFont ? t("textEdit.missingFont", { family }) : undefined}
        ref={ref}
        value={value}
        onChange={(event) => {
          const nextVal = event.target.value;
          setValue(nextVal);
          // Dynamically update text node box in real-time without quitting editing mode
          if (node.id && onUpdate) {
            onUpdate(nextVal);
          }
        }}
        onBlur={finishEdit}
        onKeyDown={(event) => {
          // An IME composition owns every key while composing — Escape picks a
          // candidate (macOS) and Windows fires keystrokes with keyCode 229.
          // Guard like the rest of the codebase (ime_textarea.jsx) so a
          // composition like selecting a candidate never commits and closes.
          if (event.nativeEvent.isComposing || event.keyCode === 229) {
            event.stopPropagation();
            return;
          }
          // Cmd+Enter / Ctrl+Enter or Escape finishes text editing and commits value
          const isCmdOrCtrl = event.metaKey || event.ctrlKey;
          if (event.key === "Escape" || (event.key === "Enter" && isCmdOrCtrl)) {
            event.preventDefault();
            event.currentTarget.blur();
            return;
          }
          // The stage's shortcuts must not fire while typing.
          event.stopPropagation();
        }}
        spellCheck={false}
        rows={1}
        className={`absolute z-20 resize-none overflow-hidden border-none bg-transparent p-0 outline-none ${
          // A fixed text box wraps live like the committed canvas render;
          // auto-width point text keeps the historical single-line behaviour.
          fixedBox ? "whitespace-pre-wrap break-words" : "whitespace-pre"
        }`}
        style={{
          left: node.x * viewport.zoom + viewport.panX,
          top: node.y * viewport.zoom + viewport.panY - keyboard.shift,
          // A fixed box never widens under the caret; the canvas draws the same
          // box so editing must not reframe it.
          width: fixedBox
            ? node.boxWidth * viewport.zoom
            : Math.max(node.width * viewport.zoom, fontSize),
          // Auto height grows the box with wrapped lines as the user types; the
          // committed canvas render measures the same wrap, and the box starts
          // no shorter than that last measured height.
          height: "auto",
          minHeight: Math.max(node.height * viewport.zoom, fontSize * lineHeight),
          ...(keyboard.shift > 0
            ? {
                maxHeight: textOverlayMaxHeight({
                  visibleTop: keyboard.visibleTop,
                  visibleBottom: keyboard.visibleBottom,
                  lineHeight: fontSize * lineHeight,
                }),
                overflowY: "auto",
              }
            : {}),
          margin: 0,
          padding: 0,
          border: 0,
          textIndent: 0,
          boxSizing: "border-box",
          color: node.fill,
          fontFamily: node.fontFamily,
          fontSize,
          // Weight / style / align / spacing / line height / direction mirror
          // the renderer exactly, so entering or leaving an edit never makes
          // the text jump. Stroke, shadow and highlight have no faithful
          // textarea equivalent; they only exist in the committed canvas render.
          fontWeight: node.fontWeight ?? "normal",
          fontStyle: node.italic ? "italic" : "normal",
          textAlign: node.align ?? "left",
          textTransform: node.textTransform || "none",
          textDecoration:
            [
              node.underline ? "underline" : "",
              node.strikethrough ? "line-through" : "",
            ]
              .filter(Boolean)
              .join(" ") || "none",
          letterSpacing: (node.letterSpacing ?? 0) * viewport.zoom,
          lineHeight,
          caretColor: node.fill,
          // A drop shadow is part of the layer's silhouette; leaving it out
          // makes the text look like it jumps up when editing starts.
          ...(node.shadow?.enabled
            ? {
                textShadow: `${(node.shadow.offsetX ?? 0) * viewport.zoom}px ${(node.shadow.offsetY ?? 0) * viewport.zoom}px ${(node.shadow.blur ?? 0) * viewport.zoom}px ${node.shadow.color}`,
              }
            : {}),
          // 直排: stack the characters and advance the columns with the same
          // right-to-left flow the canvas painter uses (vertical-rl).
          writingMode: vertical ? "vertical-rl" : "horizontal-tb",
          // Mirror the node's render transform: rotation then horizontal shear
          // about the box centre — the same T(c)·R·S·T(-c) chain
          // scene_geometry defines, which CSS spells as rotate()·skewX() with
          // transform-origin: center. Zoom composes because every length above
          // is already zoom-scaled and the box centre is the node's centre.
          ...(rotation || shear || node.flipH || node.flipV
            ? {
                transform: `rotate(${rotation}deg) skewX(${shear}deg) scale(${node.flipH ? -1 : 1}, ${node.flipV ? -1 : 1})`,
                transformOrigin: "center",
              }
            : {}),
        }}
      />
    </>
  );
}

EditorTextOverlay.propTypes = {
  node: PropTypes.shape({
    id: PropTypes.string,
    name: PropTypes.string,
    figmaFont: PropTypes.shape({ family: PropTypes.string, style: PropTypes.string }),
    fontMissing: PropTypes.bool,
    x: PropTypes.number.isRequired,
    y: PropTypes.number.isRequired,
    width: PropTypes.number.isRequired,
    height: PropTypes.number.isRequired,
    text: PropTypes.string,
    fill: PropTypes.string,
    fontSize: PropTypes.number.isRequired,
    fontFamily: PropTypes.string,
    fontWeight: PropTypes.string,
    italic: PropTypes.bool,
    align: PropTypes.string,
    letterSpacing: PropTypes.number,
    lineHeight: PropTypes.number,
    boxWidth: PropTypes.number,
    direction: PropTypes.string,
    rotation: PropTypes.number,
    shear: PropTypes.number,
    flipH: PropTypes.bool,
    flipV: PropTypes.bool,
  }).isRequired,
  viewport: PropTypes.shape({
    zoom: PropTypes.number.isRequired,
    panX: PropTypes.number.isRequired,
    panY: PropTypes.number.isRequired,
  }).isRequired,
  onUpdate: PropTypes.func,
  onCommit: PropTypes.func.isRequired,
};
