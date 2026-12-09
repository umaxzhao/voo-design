// A canvas drag must start from the camera the test set, never from the fit
// camera: at fit the press can land on the free-stage marquee plane instead of
// the page engine. The shared driver asserts this before every drag start.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { DRAG_CAMERA, runAltGroupCopyScenario } from "./editor-camera-driver.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await runAltGroupCopyScenario(page, DRAG_CAMERA);
  console.log(JSON.stringify({ passed: ["camera set before drag", "Alt Group copy", "copy selected", "one undo"], ...result }));
});
