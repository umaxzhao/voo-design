#!/usr/bin/env bash
# Headless Linux GUI smoke: the app must open its native file chooser.
#
# Usage: scripts/linux-native-dialog-smoke.sh <path-to-AppImage>
# Requires: Xvfb, xdotool, ImageMagick (import/convert), tesseract (eng).
# Starts a private Xvfb unless DISPLAY is already set to a capturable display.
set -euo pipefail

APP="${1:-}"
if [ -z "$APP" ] || [ ! -f "$APP" ]; then
  echo "usage: $0 <path-to-AppImage>" >&2
  exit 1
fi
APP=$(realpath "$APP")
for tool in xdotool import convert tesseract; do
  command -v "$tool" > /dev/null || { echo "missing required tool: $tool" >&2; exit 1; }
done

WORK=$(mktemp -d)
XVFB_PID=""
APP_PGID=""
cleanup() {
  if [ -n "$APP_PGID" ]; then kill -TERM -- "-$APP_PGID" 2>/dev/null || true; fi
  if [ -n "$XVFB_PID" ]; then kill "$XVFB_PID" 2>/dev/null || true; fi
  rm -rf "$WORK"
}
trap cleanup EXIT

if [ -z "${DISPLAY:-}" ]; then
  command -v Xvfb > /dev/null || { echo "missing Xvfb (no DISPLAY)" >&2; exit 1; }
  Xvfb :97 -screen 0 1440x900x24 > "$WORK/xvfb.log" 2>&1 &
  XVFB_PID=$!
  export DISPLAY=:97
  sleep 2
fi

export APPIMAGE_EXTRACT_AND_RUN=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 LIBGL_ALWAYS_SOFTWARE=1 GDK_BACKEND=x11
setsid "$APP" > "$WORK/app.log" 2>&1 &
APP_PGID=$!

WID=""
for _ in $(seq 1 40); do
  WID=$(xdotool search --name "^VOO Create$" 2>/dev/null | head -1 || true)
  [ -n "$WID" ] && break
  sleep 1
done
[ -n "$WID" ] || { echo "FAIL: main window did not appear"; tail -5 "$WORK/app.log"; exit 1; }
sleep 3

import -window "$WID" "$WORK/main.png"
OCR_LANG=eng
tesseract --list-langs 2>/dev/null | grep -q chi_sim && OCR_LANG=eng+chi_sim
TARGET=""
for psm in 3 6; do
  TARGET=$(tesseract "$WORK/main.png" stdout -l "$OCR_LANG" --psm "$psm" tsv 2>/dev/null \
    | awk -F'\t' 'tolower($12)=="import" && $11+0 > 40 && ($8+0 < best || best=="") {best=$8; line=$7+$9/2" "$8+$10/2} END {print line}' || true)
  [ -n "$TARGET" ] && break
done
if [ -z "$TARGET" ]; then
  echo "FAIL: could not locate the Import control by OCR"
  exit 1
fi
echo "Import control at: $TARGET"
set -- $TARGET
xdotool mousemove "$1" "$2" click 1
sleep 2
echo "windows after click: $(for w in $(xdotool search --name . 2>/dev/null); do echo -n \"[$(xdotool getwindowname $w 2>/dev/null)] \"; done)"

DIALOG=""
for _ in $(seq 1 12); do
  DIALOG=$(xdotool search --name "Select File|Open File|Choose File|打开|选择文件" 2>/dev/null | head -1 || true)
  [ -n "$DIALOG" ] && break
  sleep 1
done
[ -n "$DIALOG" ] || { echo "FAIL: no native file chooser after clicking Import"; exit 1; }

TITLE=$(xdotool getwindowname "$DIALOG" 2>/dev/null || true)
import -window "$DIALOG" "$WORK/dialog.png" 2>/dev/null || true
COLORS=$(convert "$WORK/dialog.png" -format "%k" info: 2>/dev/null || echo 0)
[ "${COLORS:-0}" -gt 10 ] || { echo "FAIL: file chooser screenshot is blank ($TITLE)"; exit 1; }

xdotool windowfocus "$DIALOG" 2>/dev/null || true
sleep 1
xdotool key Escape
sleep 2
if xdotool search --name "Select File|Open File|Choose File|打开|选择文件" > /dev/null 2>&1; then
  echo "FAIL: file chooser did not close on Escape"
  exit 1
fi
echo "PASS: native file chooser opened and closed (title: $TITLE, colors: $COLORS)"
