#!/usr/bin/env bash
# One-click Linux desktop acceptance (WSL).
#
# Builds the AppImage/deb, patches the AppImage desktop entry, runs the native
# open/save dialog smokes, opens a document and checks that the poster rendered,
# and runs the related unit tests. Prints PASS/SKIP/FAIL per step and keeps the
# logs. SKIP means a step could not run in this environment; it never fails the
# run. A FAIL exits non-zero.
#
# Usage: scripts/accept-linux.sh [--app <AppImage>] [--skip-build] [--skip-tests]
# Logs:  $VOO_ACCEPT_LOG_DIR (default /tmp/voo-linux-accept)
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT" || exit 2
LOG_DIR=${VOO_ACCEPT_LOG_DIR:-/tmp/voo-linux-accept}
mkdir -p "$LOG_DIR"
RESULTS=()
APP=""
SKIP_BUILD=0
SKIP_TESTS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --app) APP=${2:-}; shift 2 ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    --skip-tests) SKIP_TESTS=1; shift ;;
    *) echo "usage: $0 [--app <AppImage>] [--skip-build] [--skip-tests]" >&2; exit 2 ;;
  esac
done
record() { RESULTS+=("$1|$2|$3"); echo "RESULT $1 $2 $3"; }
DOC=${VOO_DOCUMENT:-$ROOT/docs/examples/form-poster.voo}

# ---- preflight -------------------------------------------------------------
MISSING=""
for tool in node npm xvfb-run Xvfb xdotool import convert tesseract; do
  command -v "$tool" > /dev/null || MISSING="$MISSING $tool"
done
if [ -n "$MISSING" ]; then
  record PREFLIGHT FAIL "missing:$MISSING"
else
  record PREFLIGHT PASS "node $(node -v)"
fi
command -v zenity > /dev/null || record ZENITY SKIP "zenity missing: native open/save dialogs stay silent"
command -v fluxbox > /dev/null || record FLUXBOX SKIP "fluxbox missing: dialogs may not take focus"
command -v desktop-file-validate > /dev/null || record DESKTOP_VALIDATE SKIP "desktop-file-utils missing"

# ---- build -----------------------------------------------------------------
if [ "$SKIP_BUILD" = 0 ] && [ -z "$APP" ]; then
  npm run build > "$LOG_DIR/build.log" 2>&1
  [ $? = 0 ] && record FRONTEND_BUILD PASS "see $LOG_DIR/build.log" || record FRONTEND_BUILD FAIL "see $LOG_DIR/build.log"
  mkdir -p src-tauri/resources/native-editor
  tauri build --bundles appimage,deb --config \
    '{"build":{"beforeBuildCommand":"npm run build && node scripts/build-tauri-cli-bridge.mjs"}}' \
    > "$LOG_DIR/tauri-build.log" 2>&1
  [ $? = 0 ] && record TAURI_BUILD PASS "see $LOG_DIR/tauri-build.log" || record TAURI_BUILD FAIL "see $LOG_DIR/tauri-build.log"
  APP=$(ls -t src-tauri/target/release/bundle/appimage/*.AppImage 2>/dev/null | head -1)
fi
[ -n "$APP" ] && APP=$(realpath "$APP")
if [ -z "$APP" ] || [ ! -f "$APP" ]; then
  record APPIMAGE SKIP "no AppImage (build failed, or --skip-build without --app)"
else
  record APPIMAGE PASS "$APP"
  node scripts/patch-appimage-desktop.mjs "$APP" > "$LOG_DIR/patch-appimage.log" 2>&1
  [ $? = 0 ] && record PATCH_APPIMAGE PASS "$(tail -1 "$LOG_DIR/patch-appimage.log")" \
             || record PATCH_APPIMAGE FAIL "see $LOG_DIR/patch-appimage.log"

  if [ -f "$DOC" ]; then
    env -u DISPLAY VOO_DOCUMENT="$DOC" timeout 300 bash scripts/linux-native-dialog-smoke.sh "$APP" > "$LOG_DIR/open-dialog.log" 2>&1
    [ $? = 0 ] && record OPEN_DIALOG PASS "$(grep -E '^PASS' "$LOG_DIR/open-dialog.log" | tail -1)" \
               || record OPEN_DIALOG FAIL "$(tail -2 "$LOG_DIR/open-dialog.log" | tr '\n' ' ')"
    env -u DISPLAY VOO_DOCUMENT="$DOC" timeout 300 bash scripts/linux-native-save-dialog-smoke.sh "$APP" > "$LOG_DIR/save-dialog.log" 2>&1
    [ $? = 0 ] && record SAVE_DIALOG PASS "$(grep -E '^PASS' "$LOG_DIR/save-dialog.log" | tail -1)" \
               || record SAVE_DIALOG FAIL "$(tail -2 "$LOG_DIR/save-dialog.log" | tr '\n' ' ')"
  else
    record OPEN_DIALOG SKIP "document not found: $DOC"
    record SAVE_DIALOG SKIP "document not found: $DOC"
  fi

  timeout 180 xvfb-run -a -s "-screen 0 1440x900x24" bash -c '
    export APPIMAGE_EXTRACT_AND_RUN=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 LIBGL_ALWAYS_SOFTWARE=1 GDK_BACKEND=x11
    "$0" "$1" > "$2/app.log" 2>&1 &
    PID=$!
    sleep 32
    WID=$(xdotool search --name "^VOO Create$" 2>/dev/null | head -1)
    [ -n "$WID" ] && import -window "$WID" "$2/open-document.png" 2>/dev/null
    kill $PID 2>/dev/null || true
    pkill -f voo-design-tauri 2>/dev/null || true
  ' "$APP" "$DOC" "$LOG_DIR" > /dev/null 2>&1
  MEAN=$(convert "$LOG_DIR/open-document.png" -format '%[fx:mean]' info: 2>/dev/null || echo 0)
  POSTER=$(tesseract "$LOG_DIR/open-document.png" stdout --psm 11 2>/dev/null | grep -c -E "FORM|DESIGN|noise|form")
  if [ "${POSTER:-0}" -ge 2 ]; then
    record OPEN_DOCUMENT PASS "mean=$MEAN poster_lines=$POSTER"
  else
    record OPEN_DOCUMENT FAIL "mean=$MEAN poster_lines=$POSTER (editor did not render the document)"
  fi
fi

# ---- unit tests ------------------------------------------------------------
if [ "$SKIP_TESTS" = 0 ]; then
  npx vitest run \
    tests/unit/local_engine_server.test.js \
    tests/unit/tauri_desktop_file_io.test.js \
    tests/unit/unified_voo_storage.test.js \
    tests/unit/local_engine_client_and_ui.test.jsx \
    tests/unit/patch_appimage_desktop.test.js \
    --reporter=dot > "$LOG_DIR/unit-tests.log" 2>&1
  if [ $? = 0 ]; then
    record UNIT_TESTS PASS "$(grep -E 'Tests  ' "$LOG_DIR/unit-tests.log" | tail -1 | tr -s ' ')"
  else
    record UNIT_TESTS FAIL "$(grep -E 'Tests  ' "$LOG_DIR/unit-tests.log" | tail -1 | tr -s ' ')"
  fi
else
  record UNIT_TESTS SKIP "--skip-tests"
fi

# ---- summary ---------------------------------------------------------------
echo
printf '%-18s %-6s %s\n' STEP RESULT DETAIL
FAILED=0
for entry in "${RESULTS[@]}"; do
  IFS='|' read -r name state detail <<< "$entry"
  [ "$state" = FAIL ] && FAILED=$((FAILED + 1))
  printf '%-18s %-6s %s\n' "$name" "$state" "$detail"
done
echo
echo "logs: $LOG_DIR"
[ "$FAILED" = 0 ] && echo "ACCEPT: no FAIL (SKIP allowed)" || echo "ACCEPT: $FAILED FAIL"
[ "$FAILED" = 0 ]
