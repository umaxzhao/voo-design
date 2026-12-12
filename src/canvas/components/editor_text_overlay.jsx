import { useI18n } from "../use_i18n.js";
import { isFigmaFontAvailable } from "../figma/figma-text.js";
import PropTypes from "prop-types";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { textLineHeight } from "../editor/text_metrics.js";
import { textOverlayMaxHeight, textOverlayShift } from "../editor/text_overlay_visibility.js";
import { createUnmountGuard } from "./agent-panel/unmount_guard.js";

/**
 * Where the caret starts when the overlay opens. A new, empty text layer has
 * nothing to protect, so selecting all is harmless. An existing layer must not
 * lose its content to the first keystroke, so the caret goes to the end instead
 * of selecting everything.
 *
 * @returns {number|null} caret offset, or null to keep the select-all gesture.
 */
export function initialTextCaret(value) {
  return typeof value === "string" && value.length > 0 ? value.length : null;
}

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
  engine = null,
  onCommit,
  onUpdate,
}) {
  const { t } = useI18n();
  // Match the actual first face exactly: "Interstate" must not match "Inter".
  const family = node.fontFamily?.split(",")[0].trim().replace(/^['"]|['"]$/g, "") || node.figmaFont?.family;
  const genericFamily = /^(sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace)$/i.test(family ?? "");
  const missingFont = family && !genericFamily && !isFigmaFontAvailable(family);
  const ref = useRef(null);
  const [, forceViewport] = useState(0);
  // Zoom/pan can change while the editor is open: read the live viewport and
  // re-render on the engine's paints so the caret stays over the glyphs.
  useEffect(() => {
    if (!engine?.subscribeRender) return undefined;
    return engine.subscribeRender(() => forceViewport((n) => n + 1));
  }, [engine]);
  const liveViewport = engine?.getViewport?.() ?? viewport;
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
  /** IME composition owns the value until compositionend; updates wait. */
  const compositionRef = useRef(null);
  const lastNotifiedRef = useRef(node.text ?? "");
  const notifyUpdate = (text) => {
    if (committedRef.current || !node.id || !onUpdate || lastNotifiedRef.current === text) return;
    lastNotifiedRef.current = text;
    onUpdate(text);
  };
  const finishEdit = () => {
    if (committedRef.current) return;
    committedRef.current = true;
    const pending = compositionRef.current;
    commitRef.current(pending?.cancelled ? pending.value : valueRef.current);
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
    const caret = initialTextCaret(valueRef.current);
    if (caret === null) element.select();
    else element.setSelectionRange(caret, caret);
    element.scrollTop = 0;
    element.scrollLeft = 0;

    // Some composing keys also produce a separate, cancelable textarea edit.
    // Leave keydown and insertCompositionText to the IME so it can resolve
    // the candidate, suppressing only the extra newline or literal space.
    const guardCandidateInput = (event) => {
      if (!compositionRef.current || !event.cancelable) return;
      if (event.inputType === "insertLineBreak" || (event.inputType === "insertText" && event.data === " ")) {
        event.preventDefault();
      }
    };
    element.addEventListener("beforeinput", guardCandidateInput);
    return () => element.removeEventListener("beforeinput", guardCandidateInput);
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

  const overlayTop = Math.max(0, node.y * liveViewport.zoom + liveViewport.panY);
  const fontSize = node.fontSize * liveViewport.zoom;
  // textLineHeight() resolves both ratio and pixel line heights the same way
  // the canvas renderer does; CSS must receive the absolute, zoomed value.
  const lineHeight = textLineHeight(node) * liveViewport.zoom;
  const [boxMaxHeight, setBoxMaxHeight] = useState(null);
  useLayoutEffect(() => {
    const stage = ref.current?.closest('[data-ui-guide="artwork"]') ?? ref.current?.parentElement;
    const height = stage?.clientHeight ?? 0;
    setBoxMaxHeight(height > 0 ? Math.max(lineHeight, height - overlayTop) : null);
  }, [overlayTop, lineHeight, node.id]);
  const textTransform = node.textCase === "upper" ? "uppercase"
    : node.textCase === "lower" ? "lowercase"
    : node.textCase === "title" ? "capitalize"
    : "none";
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
            left: Math.max(0, node.x * liveViewport.zoom + liveViewport.panX),
            top: Math.max(0, node.y * liveViewport.zoom + liveViewport.panY - 32 - keyboard.shift),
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
          // Pinyin candidates are not committed text: mirror the live value
          // into the textarea but do not resize or repaint the canvas node.
          if (!compositionRef.current) notifyUpdate(nextVal);
        }}
        onCompositionStart={({ currentTarget: field }) => {
          compositionRef.current = {
            cancelled: false,
            value: field.value, start: field.selectionStart, end: field.selectionEnd,
            direction: field.selectionDirection,
          };
        }}
        onCompositionEnd={(event) => {
          const before = compositionRef.current;
          compositionRef.current = null;
          if (before?.cancelled) {
            // Restoring only the controlled value moves the caret to the end.
            // Restore the DOM range too, before the next composition starts.
            const field = event.currentTarget;
            field.value = before.value;
            field.setSelectionRange(before.start, before.end, before.direction);
            valueRef.current = before.value;
            setValue(before.value);
            return;
          }
          valueRef.current = event.currentTarget.value;
          setValue(event.currentTarget.value);
          notifyUpdate(event.currentTarget.value);
        }}
        onBlur={finishEdit}
        onKeyDown={(event) => {
          // Escape while composing cancels the IME; remember it so a late
          // compositionend cannot commit the abandoned pinyin.
          const composition = compositionRef.current;
          if (composition && event.key === "Escape") composition.cancelled = true;
          // Some IMEs omit the key flags, others send 229 before compositionstart.
          if (composition || event.nativeEvent.isComposing || event.keyCode === 229) {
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
        className={`absolute z-20 resize-none overflow-auto border-none bg-transparent p-0 outline-none ${
          // A fixed text box wraps live like the committed canvas render;
          // auto-width point text keeps the historical single-line behaviour.
          fixedBox ? "whitespace-pre-wrap break-words" : "whitespace-pre"
        }`}
        style={{
          left: node.x * liveViewport.zoom + liveViewport.panX,
          top: Math.max(0, overlayTop - keyboard.shift),
          maxHeight: boxMaxHeight ?? undefined,
          // A fixed box never widens under the caret; the canvas draws the same
          // box so editing must not reframe it.
          width: fixedBox
            ? node.boxWidth * liveViewport.zoom
            : Math.max(node.width * liveViewport.zoom, fontSize),
          // Auto height grows the box with wrapped lines as the user types; the
          // committed canvas render measures the same wrap, and the box starts
          // no shorter than that last measured height.
          height: "auto",
          minHeight: Math.min(
            Math.max(node.height * liveViewport.zoom, lineHeight),
            boxMaxHeight ?? Infinity,
          ),
          ...(keyboard.shift > 0
            ? {
                maxHeight: textOverlayMaxHeight({
                  visibleTop: keyboard.visibleTop,
                  visibleBottom: keyboard.visibleBottom,
                  lineHeight,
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
          textTransform,
          textDecoration:
            [
              node.underline ? "underline" : "",
              node.strikethrough ? "line-through" : "",
            ]
              .filter(Boolean)
              .join(" ") || "none",
          letterSpacing: (node.letterSpacing ?? 0) * liveViewport.zoom,
          lineHeight: `${lineHeight}px`,
          caretColor: node.fill,
          // A drop shadow is part of the layer's silhouette; leaving it out
          // makes the text look like it jumps up when editing starts.
          ...(node.shadow?.enabled
            ? {
                textShadow: `${(node.shadow.offsetX ?? 0) * liveViewport.zoom}px ${(node.shadow.offsetY ?? 0) * liveViewport.zoom}px ${(node.shadow.blur ?? 0) * liveViewport.zoom}px ${node.shadow.color}`,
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
