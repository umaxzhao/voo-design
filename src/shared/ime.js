/**
 * True while an IME composition owns a key. React's synthetic events carry the
 * native flag on `nativeEvent`; plain DOM events expose it directly. Some
 * Windows IMEs only report keyCode 229.
 */
export function isComposingEvent(event) {
  const native = event?.nativeEvent ?? event;
  return Boolean(
    native?.isComposing ||
      event?.isComposing ||
      native?.keyCode === 229 ||
      event?.keyCode === 229,
  );
}
