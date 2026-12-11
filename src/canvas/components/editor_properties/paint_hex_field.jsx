import PropTypes from "prop-types";
import { useEffect, useRef, useState } from "react";
import { isComposingEvent } from "../../../shared/ime.js";

/** `<input type="color">` only accepts full 6-digit hex, not names or rgba(). */
export const HEX_COLOUR = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Normalise a hex field's text: add the #, expand the 3-digit shorthand. */
export function parseHex(text) {
  let hex = String(text).trim().toLowerCase();
  if (!hex.startsWith("#")) hex = `#${hex}`;
  if (/^#[0-9a-f]{3}$/.test(hex)) {
    hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  }
  return HEX_COLOUR.test(hex) ? hex : null;
}

/** The parsed colour plus whether the current text is an error worth showing. */
export function hexDraftState(text) {
  const hex = parseHex(text);
  return { hex, invalid: hex === null && String(text ?? "").trim().length > 0 };
}

/**
 * Editable hex text, Figma-style: commits on blur or Enter, accepts `abc`,
 * `#abc` and `aabbcc` as well as the full `#aabbcc`. Invalid text snaps back
 * to the current colour (the keyed defaultValue re-renders it).
 */
export function HexField({
  value = null,
  onCommit,
  ariaLabel
}) {
  const valid = HEX_COLOUR.test(value ?? "");
  const [draft, setDraft] = useState(valid ? value : "");
  const [invalid, setInvalid] = useState(false);
  // Enter commits and then blurs; the blur must not commit the same value twice.
  const lastCommittedRef = useRef(null);
  const skipBlurCommitRef = useRef(false);
  useEffect(() => {
    setDraft(valid ? value : "");
    setInvalid(false);
    lastCommittedRef.current = null;
  }, [value, valid]);
  const commit = () => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    const state = hexDraftState(draft);
    setInvalid(state.invalid);
    if (state.hex && state.hex !== value && state.hex !== lastCommittedRef.current) {
      lastCommittedRef.current = state.hex;
      onCommit(state.hex);
    }
  };
  return <input type="text" value={draft} spellCheck={false} aria-label={ariaLabel} aria-invalid={invalid || undefined} title={invalid ? "Enter a hex colour like #A1B2C3" : undefined} onChange={event => {
    setDraft(event.target.value);
    if (invalid) setInvalid(false);
  }} onKeyDown={event => {
    if (isComposingEvent(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      skipBlurCommitRef.current = true;
      setDraft(valid ? value : "");
      setInvalid(false);
      event.currentTarget.blur();
    }
  }} onBlur={commit} className={`min-w-0 flex-1 bg-transparent px-1 py-0.5 text-[11px] font-mono tabular-nums outline-none uppercase cursor-text placeholder:text-neutral-400 ${invalid ? "text-rose-400 ring-1 ring-rose-400 rounded-lg" : "text-neutral-100"}`} />;
}
HexField.propTypes = {
  value: PropTypes.string,
  onCommit: PropTypes.func.isRequired,
  ariaLabel: PropTypes.string.isRequired
};
