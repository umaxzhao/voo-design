#!/usr/bin/env bash
# Headless Linux GUI smoke: the app must open its native file chooser.
#
# Usage: VOO_DOCUMENT=<path-to.voo> scripts/linux-native-dialog-smoke.sh <path-to-AppImage>
# The document is required: the Open shortcut is handled by the mounted editor.
# Requires: Xvfb, xdotool, ImageMagick (import/convert), tesseract (eng).
# Starts a private Xvfb unless DISPLAY is already set to a capturable display.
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
for tool in xdotool import convert tesseract; do
  command -v "$tool" > /dev/null || { echo "missing required tool: $tool" >&2; exit 1; }
done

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
setsid "$APP" "$VOO" > "$WORK/app.log" 2>&1 &
APP_PGID=$!

WID=""
for _ in $(seq 1 40); do
  WID=$(xdotool search --name "^VOO Create$" 2>/dev/null | head -1 || true)
  [ -n "$WID" ] && break
  sleep 1
done
[ -n "$WID" ] || { echo "FAIL: main window did not appear"; tail -5 "$WORK/app.log"; exit 1; }
sleep 3

# Trigger Open from the WebView shortcut (Ctrl+O); no OCR needed. The first
# press can land before the editor finishes mounting, so retry a few times.
CHOOSER="zenity|Select File|Open File|Choose File|打开|选择文件"
DIALOG=""
COLORS=0
xdotool windowactivate "$WID" 2>/dev/null || xdotool windowfocus "$WID" 2>/dev/null || true
for _attempt in 1 2 3; do
  sleep 1
  xdotool key ctrl+o
  for _ in $(seq 1 10); do
    for w in $(xdotool search --name "$CHOOSER" 2>/dev/null || true); do
      import -window "$w" "$WORK/dialog-$w.png" 2>/dev/null || continue
      c=$(convert "$WORK/dialog-$w.png" -format "%k" info: 2>/dev/null || echo 0)
      if [ "${c:-0}" -gt 10 ] && [ -z "$DIALOG" ]; then DIALOG=$w; COLORS=$c; fi
    done
    [ -n "$DIALOG" ] && break
    sleep 1
  done
  [ -n "$DIALOG" ] && break
done
[ -n "$DIALOG" ] || { echo "FAIL: no non-blank native file chooser after Ctrl+O"; exit 1; }
TITLE=$(xdotool getwindowname "$DIALOG" 2>/dev/null || true)

for w in $(xdotool search --name "$CHOOSER" 2>/dev/null || true); do
  if command -v fluxbox > /dev/null; then
    xdotool windowactivate "$w" 2>/dev/null || true
  else
    xdotool windowfocus "$w" 2>/dev/null || true
  fi
  sleep 0.5
  xdotool key Escape 2>/dev/null || true
done
sleep 2
if xdotool search --name "$CHOOSER" > /dev/null 2>&1; then
  CANCEL=$(tesseract "$WORK/dialog-$DIALOG.png" stdout -l eng+chi_sim --psm 11 tsv 2>/dev/null \
    | awk -F'\t' '!found && (tolower($12)=="cancel" || $12=="取消") {print $7+$9/2, $8+$10/2; found=1}')
  if [ -n "$CANCEL" ]; then
    set -- $CANCEL
    xdotool mousemove "$1" "$2" click 1
    sleep 2
  fi
fi
if xdotool search --name "$CHOOSER" > /dev/null 2>&1; then
  echo "FAIL: file chooser did not close on Escape"
  exit 1
fi
echo "PASS: native file chooser opened and closed (title: $TITLE, colors: $COLORS)"
