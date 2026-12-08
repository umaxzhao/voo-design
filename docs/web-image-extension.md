# Web images with Voo Create

The hosted editor at `https://voo.run/editor/` can send a prompt to a ChatGPT or Gemini tab in your Chrome profile and place the returned image on the canvas. Use the ChatGPT or Gemini button on the contextual toolbar, or call `generate_image_web` through the design agent. The hosted editor requires extension 0.2.1 or later.

## Install or update the extension

1. Download the Voo Create ZIP in the editor's installation guide and unzip it.
2. Open `chrome://extensions` and turn on Developer mode.
3. Choose Load unpacked and select the folder containing `manifest.json`. To update an unpacked install, replace the files in the existing extension folder and click Reload on its card.
4. Refresh the editor, submit a prompt, and sign in in the provider tab if prompted. Return to the editor and resubmit the preserved prompt after signing in.

From a source checkout, `npm run build:extension` builds the scripts under `extension/dist`. Load `extension/` as the unpacked extension. When updating the hosted download, package `manifest.json`, `canvas-panel.html`, `dist/` and `icons/` at the root of `public/downloads/voo-chrome-extension.zip`.

## Canvas inside ChatGPT and Gemini

Hover over the Voo Create button at the midpoint of the right edge. Voo Create 0.2.7 opens the editable canvas beside the launcher after a short delay. The launcher stays in place, and the editor leaves a margin around the canvas and a gutter for the launcher. Move outside the editor and launcher to hide the panel after half a second. Activate the launcher by click or keyboard to pin the panel, and activate it again to close. Reopen the panel to resume the same canvas. The panel prefers the local desktop editor when its health endpoint responds and uses the hosted editor otherwise. The extension hosts the panel in its own frame and leaves the provider's security headers in place.

The Chrome toolbar uses the desktop app's mint-to-lilac icon. In ChatGPT and Gemini the VOO mark rotates once every 1.8 seconds on a launcher that cycles through the original palette. Both animations stop when the operating system requests reduced motion.

## Message routing

Open the ChatGPT or Gemini image prompt on the canvas and select Batch. Enter one prompt per line and submit the batch. Blank lines are ignored. The renderer submits one prompt at a time through the existing extension transport and waits for its result before advancing. The batch uses the same reference selection for each prompt, places completed images side by side, and adds one undo entry. If a prompt fails, completed images are inserted and the failed and remaining prompts stay in the input for retry.

Voo Create 0.2.8 adds a VOO button at the lower-right of eligible ChatGPT and Gemini generated images. A click downloads the rendered image with the provider's existing media path and inserts it as an undoable image layer in the most recently used VOO editor tab. If that editor has no canvas, the extension opens a canvas in the browser. The browser chooses the local editor when available and otherwise uses the hosted editor.

Voo Create 0.2.5 submits to an existing ChatGPT or Gemini tab when available. It prefers an active tab, then the most recently used tab. If an existing tab has lost its content script, the extension restores the connection in that tab. When a provider has no open tab, overlapping requests share one tab creation. The desktop bridge opens Chrome in the background only when the extension is disconnected, and leaves the provider tab selection to the extension.

The hosted editor probes the extension before opening the composer. The extension accepts generation requests from top-level `voo.run/editor/` documents and returns job progress and results to the requesting document. Both web providers use the same content scripts for prompt submission and image collection. The editor inserts the result through its regular image insertion operation.

The desktop toolbar and Agent use the same local bridge. Electron exposes it through preload IPC. Tauri exposes it through the local editor HTTP service on `127.0.0.1:17633`. Both use the extension's loopback WebSocket on `127.0.0.1:17632` with the origin pinned by the manifest key. Voo Create 0.2.2 reconnects on Chrome startup, provider tab load and periodic alarm, including after the extension worker goes idle before the desktop service starts. The desktop path polls for sign-in for up to five minutes.

## Acceptance for `platform.hosted-web-image`

| Check | Evidence and scope |
| --- | --- |
| Extension configuration and request ownership | `tests/unit/hosted_web_image.test.js` covers the manifest allowlist, both provider routes, correct recipient and source tab, and provider-tab closure. The manifest test reproduced the missing allowlist before the fix. |
| Hosted toolbar and canvas | `tests/e2e/hosted-web-image.e2e.mjs` loads the shipped ZIP in a temporary Chromium profile and hosts the built editor on the production origin via interception. It exercises actual toolbar clicks, submits to controlled provider pages, checks the returned pixel and one-step undo, and retries Gemini after a simulated sign-in. |
| Remaining acceptance | Authenticated ChatGPT and Gemini pages, provider CDN downloads, browser restart and project reopen are separate checks. The browser fixture serves its own provider pages and incurs no provider generation requests. |

On 2026-12-06 the suite passed with the local build and with the live hosted editor (`VOO_WEB_IMAGE_LIVE=1`) using Chromium 159 on macOS. The served entry point referenced `index-CeQ6kn1u.js` and matched the local `dist/index.html` byte for byte. Both extension archives had SHA-256 `b439ff7d4ffb9bea9a6dd7e1d8fc025eaf9ece34416d5e6c4cc175737fa3d013`. Logs are `/private/tmp/voo-web-image-candidate-browser.log` and `/private/tmp/voo-web-image-production-browser.log`. The full unit run recorded 27 failures and 5,730 passes in `/private/tmp/voo-web-image-full-units.log`.

## Acceptance for `platform.desktop-web-image`

| Check | Evidence and scope |
| --- | --- |
| Native toolbar routing | The installed Tauri build showed the extension installation prompt even after the local bridge reported `linked:true`. The same toolbar opened the Gemini composer in the rebuilt Tauri app. `tests/unit/web_image_gen.test.js` checks desktop transport selection without a Chrome runtime in the renderer. |
| Authenticated Gemini and canvas | On 2026-12-06, a locally rebuilt and ad hoc signed Tauri app sent the ceramic rocket prompt from `Design2` through Voo Create 0.2.2. Chrome showed the prompt in a genuine Gemini turn and offered full-size image download. The native canvas selected a new `图片` layer and enabled Undo. The existing app window remained open during the test. |
| Build identity and remaining coverage | The native test build was based on `9e22940f` with the desktop and extension fixes applied. Test Mach-O SHA-256 `c31e8d33dd105a071775e485709dd62a31992632f8015815de6e099e848d1a0e` after bundle signing. Native build log `/private/tmp/voo-create-native-final.log`. Targeted tests `/private/tmp/voo-create-targeted.log`. Electron, real ChatGPT, sleep recovery and project reopen remain separate checks. |

Live desktop evidence is in `/private/tmp/voo-create-live-gemini-evidence.txt`. The hosted fixture also passed for both providers with 0.2.2 (`/private/tmp/voo-create-hosted-browser.log`). The release run on `8b15e170` passed registration, build and design lint, then stopped at the unit gate with 33 failures and 5,729 passes (`/private/tmp/voo-create-release-report.json`). Twenty-seven named failures matched the preceding release run. The other six reproduced on the `6d5d46a4` parent (`/private/tmp/voo-create-baseline-tests.log`). Only this evidence document changed after the reported run.

The `Design2` canvas was exported in the original native test window on 2026-12-06. The 1200 × 800 PNG visibly contains the generated mint ceramic rocket. The export is `/private/tmp/voo-gemini-design2-canvas.png` with SHA-256 `2e8f2e79ecbb0cb2cad11bcf28ba39397d416d1f4d5e927d53e8ba237534aff3`.

## Acceptance for `platform.provider-floating-canvas`

The regression first reproduced the missing launcher with the prior ZIP. With 0.2.3 the same Chromium suite passed both providers under strict `frame-src` and Trusted Types fixtures. It verifies the button position, a loaded editor, hide/reopen without document reload, unchanged provider URL and the original image flow. See `/private/tmp/voo-float-before.log` and `/private/tmp/voo-float-final-v2.log`. In the user's regular Chrome profile, the live ChatGPT home page and Gemini rocket conversation both opened `127.0.0.1:17633/?embed=1` with real canvas tools, without an onboarding prompt. Long-term project persistence across chat sites was not tested.

## ChatGPT reference image regression

On 2026-12-06 the reported ChatGPT turn contained the submitted prompt, reference attachment and a generated 1672 × 941 website image. The image was recovered using ChatGPT's download control. The live page uses a labelled contenteditable composer and send control without the previous form or IDs. The first file input was a camera control, and the generated response used `generated-image-preview` beside separate user attachments.

Voo Create 0.2.4 selects the current message form controls by their observed labels and collects generated images from assistant output. The previous ZIP failed against the current composer fixture. The updated ZIP passed selected-image attachment, rejection of the early user-attachment preview, a new canvas image with the expected pixels, and one-step undo. Gemini and both embedded canvas entries also passed. Logs: `/private/tmp/voo-chatgpt-reference-regression-utf8.log`, `/private/tmp/voo-chatgpt-reference-e2e-utf8.log`, `/private/tmp/voo-chatgpt-reference-verified-units.log`. The reported real output was recovered without a second live generation request.

## Acceptance for provider tab reuse

On 2026-12-06 the regression suite reproduced five failures, including desktop launch of a provider URL with an active bridge, missing reuse of an existing legacy ChatGPT tab, racing requests that opened multiple tabs, and an existing tab with a missing message receiver. The 0.2.5 candidate passed 47 focused unit tests. Both Chromium runs submitted through the existing ChatGPT and Gemini conversation tabs, checked the original conversation URLs and one tab per provider after generation, and checked the canvas pixels. The second run removed automatic content script injection on both fixtures and passed after the extension reattached the content script in the original tabs.

The tested ZIP has SHA-256 `8073d883c37de805a99bf1d22698104b26577f2c6941d053ffa459a7bb88fa8a`. Voo Create 0.2.5 loaded in the regular Chrome profile. The installed Tauri app restarted the local engine from the updated source checkout at 12:18 local time and the bridge reported `linked:true`. Live provider generation and desktop startup with Chrome entirely closed remain unverified for this change. See `/private/tmp/voo-reuse-chat-baseline.log`, `/private/tmp/voo-reuse-chat-units.log`, `/private/tmp/voo-reuse-chat-clean-browser.log` and `/private/tmp/voo-reuse-chat-clean-on-demand.log`.

Both Chromium runs and the release gate ran on `51bc801c`. Registration, build, and design lint passed. The full unit gate reported 62 failures, 5,730 passes and four skips. All 62 named failures reproduced on the `620e9fee` parent across the baseline run and targeted rerun. The candidate was held locally. See `/private/tmp/voo-reuse-chat-release-report.json`, `/private/tmp/voo-reuse-chat-release-gate.log`, `/private/tmp/voo-reuse-chat-parent.log` and `/private/tmp/voo-reuse-chat-parent-focused.log`. A separate in-place extension reload fixture could not verify a new worker through Playwright. The on-demand fixture verified delivery in both previously open tabs without a content script.

## Acceptance for extension brand icons

On 2026-12-06 the 0.2.5 archive reproduced the missing brand mark in Chromium. The 0.2.6 archive passed the same fixture on both provider origins under strict page policies. It verified the SVG mark, continuous 1.8-second rotation, static reduced-motion mode, canvas open and close, and the original chat URLs. The four 16, 32, 48, and 128 pixel RGBA images are derived from `public/voo-app-icon.png`. Chrome's extension list reported local version 0.2.6 enabled after reload. In the regular Chrome profile, both provider home pages opened and closed the local canvas via the launcher and retained their original URLs. The archive SHA-256 is `1fa7f70f9e6d9ac450543db778b512f591ebb1c3865e84a1b1c0a2b249e8ec71`. See `/private/tmp/voo-icon-baseline.log` and `/private/tmp/voo-icon-browser-quick.log`.

Candidate `94f1c863` passed module registration, build, design lint, and 27 focused unit tests. Chromium passed with the candidate editor build and with both normal and on-demand provider content script attachment. See `/private/tmp/voo-icon-unit.log`, `/private/tmp/voo-icon-browser-final.log`, and `/private/tmp/voo-icon-browser-on-demand.log`. The release command timed out during the full unit step. A direct rerun completed with 71 failures, 5,728 passes, and four skips. Each named failure matched the preceding release or reproduced on the `32c3a3e6` parent. Preview deployment was held. See `/private/tmp/voo-icon-release-gate.log`, `/private/tmp/voo-icon-units-full.log`, `/private/tmp/voo-icon-parent-focused.log`, and `/private/tmp/voo-icon-parent-packaging.log`.

## Acceptance for hover and right-edge docking

The original VOO Create implementation in the archived `voo-run/src/content/panel.js` specifies 140 ms for hover reveal and 500 ms for automatic dismissal. Version 0.2.6 reproduced the hidden panel after hover in `/private/tmp/voo-hover-baseline.log`. The final 0.2.7 archive has SHA-256 `9c0188a5195b4a9c0ee849f43651e901b76bd1d47dce7cc7d454365adbdbf99b`. The Chromium fixture checks the viewport margins, stationary launcher, opening on hover, automatic dismissal after exiting left, pinning, retained iframe state, reduced motion, narrow layouts, and the original provider URL.

The 0.2.7 archive passed Chromium with both automatic and on-demand script attachment. The fixture checks a 12 px top and bottom inset, an 8 px gap between the panel and launcher at rest, and a 390 px viewport with keyboard activation. Logs are `/private/tmp/voo-fixed-orb-browser.log` and `/private/tmp/voo-fixed-orb-on-demand.log`. The local Chrome profile loaded the final 0.2.7 archive. The real ChatGPT home page loaded the local canvas during the embedded-frame verification. The real Gemini home page opened the panel but returned an empty `about:srcdoc` frame after reload, even though the desktop bridge was connected. The cause remains unverified.

Candidate `b1588bdd` passed module registration, build and design lint. The full unit gate reported 71 failures, 5,734 passes and four skips. The 71 named failures matched the preceding release results. Preview deployment was held. See `/private/tmp/voo-fixed-orb-release-report.json` and `/private/tmp/voo-fixed-orb-release.log`.

## Acceptance for importing chat images

Version 0.2.7 reproduced the missing control in `/private/tmp/voo-clip-before.log`. Version 0.2.8 uses the provider's generated result markers and keeps the icon separate from the image pixels. Gemini's signed-in conversation used a 1024-pixel `blob:` image inside `generated-image`, which the Chromium fixture also exercises. Regression checks cover the right-bottom position, ignoring the user attachment, provider bytes and pixels, one-step undo, and avoiding new editor tabs when an editor already has a canvas. Unit tests cover sender validation, active editor selection, fallback canvas creation and a focus failure after the image has already been inserted.

Archive SHA-256 `7d8276076a3f28d944bfd39dfc2912edca82e63c7e96e3bdd30359e38f69800c`. This import targets a browser editor tab. It uses the editor's regular image insertion operation.

Candidate `9c841533` passed 26 focused unit tests and both Chromium runs, including the ignore-synthetic-click assertion. In the regular Chrome profile, 0.2.8 showed the VOO button 8 px in from the right and bottom of a real Gemini image. The live account verification did not add an image to a user project. See `/private/tmp/voo-clip-units.log`, `/private/tmp/voo-clip-browser-final.log` and `/private/tmp/voo-clip-on-demand.log`.

The release verifier passed registration, build and design lint. The full unit gate reported 74 failures, 5,740 passes and four skips. All 74 named failures matched the preceding release gate or reproduced with the targeted parent run. Preview deployment was held. See `/private/tmp/voo-chat-clip-release-report.json`, `/private/tmp/voo-chat-clip-release.log` and `/private/tmp/voo-chat-clip-parent.log`.

## Lightweight Gemini HTML round trip

On 2026-12-06, an isolated Chromium run used the built editor at `c77219ca`, Voo Create 0.2.8, and lightweight mode configured for Gemini. The fixture returned the supplied 1376 × 768 reference as the first image result. The second request attached the selected image as `voo-reference-1.png` and prefixed the editable HTML request with `Generate an image:`. An HTML-only reply did not add layers. A direct test of the image collector with a simulated 240-second deadline returned `noImages`.

Importing that same fixture HTML with the editor's Browser tools added 37 editable nodes in the original canvas, including 15 text nodes, four vector paths, one frame and two Auto Layout containers. Editing the headline succeeded with the original reference image still present. The illustrative HTML used an original running brand and local SVG shapes. It did not test photo reconstruction or exact match to the reference. The real Gemini web conversation returned to the composer twice without HTML, in Hydrogen and Auto. No live model-to-canvas HTML result was verified, and no product code changed during this audit.

Evidence is in `/private/tmp/voo-editable-roundtrip.s0mu3L/roundtrip-verified.log` and `/private/tmp/voo-editable-roundtrip.s0mu3L/html-only-collector.log`. The first run's immediate undo assertion was inconclusive. The repeated run verified editing, source preservation and the reported layer counts.

## Automatic Gemini HTML return

With the 0.2.9 extension and the matching editor build, select an image and use ReDesign in lightweight mode with Gemini configured. A clearly editable design or HTML request from the Gemini button on a selected image uses the same import path. Normal image prompts still produce bitmap layers. Generated HTML is converted into a frame beside the existing canvas content. The import strips executable content and external asset references. Photography is represented by placeholders in this path.

Candidate `798babca` passed the normal and on-demand extension Chromium runs for both entry points. The supplied 1376 × 768 image fixture went through normal image return and a second Gemini request, with its pixels attached again as a reference. The fixture HTML automatically created 38 nodes, including 15 text layers, four vector paths, two Auto Layout containers and the enclosing frame. The headline was edited and the reference remained present. The first ReDesign regression exposed that the saved lightweight settings were absent from the startup settings cache. Registration of both keys fixed the cold-start case. The Gemini provider response in these browser runs was a fixture. The desktop service was checked through its unit transport, and a real signed-in Gemini HTML reply with this build remains unverified.

Voo Create ZIP SHA-256 `c154bf204d9aeef0a25c8a22b5a6c8838ff8d05ee36a896bc78e015b334f3b9c`. See `/private/tmp/voo-html-return-browser-final.log`, `/private/tmp/voo-html-return-on-demand-final.log`, `/private/tmp/voo-html-return-reference.log` and `/private/tmp/voo-html-return-units.log` for the 35 focused unit checks and browser results. The full gate passed registration, build and design lint, then reported 82 failures, 5,753 passes and four skips. All 82 failures matched the preceding gate or reproduced on the parent. See `/private/tmp/voo-html-return-final-report.json`, `/private/tmp/voo-html-return-final-gate.log` and `/private/tmp/voo-html-return-parent.log`. The Web preview and installed desktop runtime were not updated.

## Web image batches

The archived Voo Create workflow scheduler ran multiple prompts serially for the same provider. The current editor reproduces that workflow within the existing image prompt without requiring changes to the 0.2.9 extension. The previous editor reproduced the missing Batch control in Chromium. Both provider fixtures test prompt order, two distinct image layers, non-overlapping placement, no new provider tab, and one undo. Unit tests cover partial failures and preventing subsequent submissions when the document changes. The browser runs use fixture providers.

Candidate `481b2abe` passed module registration, build, design lint and both Chromium runs. A parallel rerun timed out on the first toolbar interaction and passed when run sequentially. The full unit gate reported 82 failures, 5,756 passes and four skips. All 82 named failures were present in the immediately preceding gate. Preview deployment was held. Evidence is in `/private/tmp/voo-batch-before.log`, `/private/tmp/voo-web-batch-units.log`, `/private/tmp/voo-web-batch-browser-retry.log`, `/private/tmp/voo-web-batch-on-demand-retry.log` and `/private/tmp/voo-web-batch-final-report.json`.

## 当前会话生成图画布

`platform.conversation-image-canvas` 使用平台和会话 ID 打开独立草稿。悬浮画布接收页面已经加载的生成图，按图片内容去重，复用编辑器的草稿恢复。

验收代码树 `2fc81199e21a3633c9764354d597670cd4a4a4f5`，父提交 `6699c3b8`。macOS Chromium 加载打包插件，在两个模拟平台页面分别导入三张不同图片，切到第二个会话时图层数为零，返回后保留原图层 ID、改名和三张图片。未验真实登录账户、历史图片未加载的情形及安装版。浏览器日志见 [/private/tmp/voo-session-final.log](/private/tmp/voo-session-final.log)。独立分支的全量单测与父提交一致，5755 通过、83 失败、4 跳过。预览发布被单测阻断。
