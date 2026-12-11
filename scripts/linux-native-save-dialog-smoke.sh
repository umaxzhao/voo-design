#!/usr/bin/env bash
# Headless Linux GUI smoke: the app must open its native save dialog.
#
# Usage: VOO_DOCUMENT=<path-to.voo> scripts/linux-native-save-dialog-smoke.sh <path-to-AppImage>
# Requires: Xvfb, xdotool, ImageMagick (import/convert), tesseract (eng),
# zenity (the Linux native dialog backend). Starts a private Xvfb and, when
# available, fluxbox so the dialog can take focus. The document is a throwaway
# copy, so an accidental save cannot touch the source.
set -euo pipefail

APP="${1:-}"
if [ -z "$APP" ] || [ ! -f "$APP" ]; then
  echo "usage: $0 <path-to-AppImage>" >&2
  exit 1
fi
APP=$(realpath "$APP")
VOO="${VOO_DOCUMENT:-}"
if [ -z "$VOO" ] || [ ! -f "$VOO" ]; then
  echo "usage: VOO_DOCUMENT=<path-to.voo> $0 <path-to-AppImage>" >&2
  exit 1
fi
for tool in xdotool import convert tesseract zenity; do
  command -v "$tool" > /dev/null || { echo "missing required tool: $tool" >&2; exit 1; }
done

CHOPPER="zenity|Save File|Save As|Select File|保存文件|另存为"
WORK=$(mktemp -d)
XVFB_PID=""
WM_PID=""
APP_PGID=""
cleanup() {
  if [ -n "$APP_PGID" ]; then kill -TERM -- "-$APP_PGID" 2>/dev/null || true; fi
  if [ -n "$WM_PID" ]; then kill "$WM_PID" 2>/dev/null || true; fi
  if [ -n "$XVFB_PID" ]; then kill "$XVFB_PID" 2>/dev/null || true; fi
  rm -rf "$WORK"
}
trap cleanup EXIT

cp "$VOO" "$WORK/document.voo"
BEFORE=$(sha256sum "$WORK/document.voo" | cut -d' ' -f1)

if [ -z "${DISPLAY:-}" ]; then
  command -v Xvfb > /dev/null || { echo "missing Xvfb (no DISPLAY)" >&2; exit 1; }
  for _n in $(seq 90 130); do
    if [ ! -e "/tmp/.X11-unix/X$_n" ] && [ ! -e "/tmp/.X$_n-lock" ]; then DISPLAY_NUM=":$_n"; break; fi
  done
  [ -n "${DISPLAY_NUM:-}" ] || { echo "no free X display between :90 and :130" >&2; exit 1; }
  Xvfb "$DISPLAY_NUM" -screen 0 1440x900x24 > "$WORK/xvfb.log" 2>&1 &
  XVFB_PID=$!
  export DISPLAY=$DISPLAY_NUM
  for _i in $(seq 1 20); do [ -e "/tmp/.X11-unix/X${DISPLAY_NUM#:}" ] && break; sleep 0.5; done
  if command -v fluxbox > /dev/null; then
    fluxbox > "$WORK/fluxbox.log" 2>&1 &
    WM_PID=$!
    sleep 2
  fi
fi

export APPIMAGE_EXTRACT_AND_RUN=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 LIBGL_ALWAYS_SOFTWARE=1 GDK_BACKEND=x11
setsid "$APP" "$WORK/document.voo" > "$WORK/app.log" 2>&1 &
APP_PGID=$!

WID=""
for _ in $(seq 1 40); do
  WID=$(xdotool search --name "^VOO Create$" 2>/dev/null | head -1 || true)
  [ -n "$WID" ] && break
  sleep 1
done
[ -n "$WID" ] || { echo "FAIL: main window did not appear"; tail -5 "$WORK/app.log"; exit 1; }
sleep 5

if [ -n "$WM_PID" ]; then
  xdotool windowactivate "$WID" 2>/dev/null || true
else
  xdotool windowfocus "$WID" 2>/dev/null || true
fi
sleep 1
xdotool key ctrl+shift+s

DIALOG=""
COLORS=0
for _ in $(seq 1 15); do
  for w in $(xdotool search --name "$CHOPPER" 2>/dev/null || true); do
    import -window "$w" "$WORK/dialog-$w.png" 2>/dev/null || continue
    c=$(convert "$WORK/dialog-$w.png" -format "%k" info: 2>/dev/null || echo 0)
    if [ "${c:-0}" -gt 10 ] && [ -z "$DIALOG" ]; then DIALOG=$w; COLORS=$c; fi
  done
  [ -n "$DIALOG" ] && break
  sleep 1
done
[ -n "$DIALOG" ] || { echo "FAIL: no non-blank native save dialog after Ctrl+Shift+S"; exit 1; }
TITLE=$(xdotool getwindowname "$DIALOG" 2>/dev/null || true)

if [ -n "$WM_PID" ]; then
  xdotool windowactivate "$DIALOG" 2>/dev/null || true
else
  xdotool windowfocus "$DIALOG" 2>/dev/null || true
fi
sleep 1
xdotool key Escape
sleep 2
if xdotool search --name "$CHOPPER" > /dev/null 2>&1; then
  echo "FAIL: save dialog did not close on Escape"
  exit 1
fi
AFTER=$(sha256sum "$WORK/document.voo" | cut -d' ' -f1)
[ "$BEFORE" = "$AFTER" ] || { echo "FAIL: the document was modified during the smoke"; exit 1; }
echo "PASS: native save dialog opened and closed (title: $TITLE, colors: $COLORS, document unchanged)"
