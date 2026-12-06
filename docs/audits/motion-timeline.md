# Optional Motion timeline

Open the canvas bottom toolbar’s More menu and choose Timeline. The panel is closed by default. It provides duration, a scrubber, playback, existing keyframe markers, and keyframe editing for the selected layer’s position, size, rotation, and opacity. Closing the panel clears the preview and leaves the canonical drawing and saved keyframes in place.

The archived VOO Create editor stored tracks on each layer and read them through a non-destructive composition clock. This revision restores those 2D tracks in regular design files. Its scope covers the timeline and its canvas preview. Video and audio track editing, the old separate Motion mode, and motion export are outside this revision.

On 2026-12-06, Chromium reproduced the missing menu item on parent `09e4c23c`. The focused test then opened the panel on demand, created X keyframes at 0 and 2 seconds, measured the midpoint at X=70 with the canonical X=20, and verified the corresponding raster pixels. It started playback, closed the panel, and confirmed the canvas returned to its base state. Unit tests verify a save/read round trip and restoration of legacy frames beyond the stored duration. Evidence is in `/private/tmp/voo-motion-browser-before.log`, `/private/tmp/voo-motion-browser-clean.log`, and `/private/tmp/voo-motion-units.log`.

Candidate `55f4c3f1` passed the focused Chromium test, module registration, the production build, and design lint. The full unit gate reported 81 failures, 5,740 passes, and four skips. The 81 failure names also appeared in the preceding project release run. Deployment was held. Native desktop and mobile timeline interaction remain unverified. See `/private/tmp/voo-motion-browser-final.log`, `/private/tmp/voo-motion-timeline-gate.log`, and `/private/tmp/voo-motion-timeline-release-evidence.json`.


## Video and HTML project export

`documents.video-export` restores the legacy Canvas/MediaRecorder path against the current sampled 2D renderer. The title-bar Export dialog shows WebM and MP4 according to recorder support. It records the page at its timeline duration, uses its frame rate up to 60 fps, and leaves the document and preview state intact. It exports silent video. Audio mixing, synchronized video-layer trim, and packaged desktop or mobile behavior remain unverified or outside this 2D timeline scope.

`documents.html-project-export` packages the legacy editable HTML renderer as `index.html`, `styles.css`, and referenced image/video files under `assets/`. It supports the page or selection. Browser-accessible media is bundled and a failed asset read stops the export. Fonts use the viewer's installed fonts. Original Gen source code, interactive application logic, 3D runtime, and all layer/effect combinations are outside the verified scope.

The parent `367d05f3` reproduced the absent format choices. `editor-project-export.e2e.mjs` checks the title-bar entry, local CSS/image rendering using only ZIP contents, video download and decoded motion pixels for available codecs, cancellation, and an unchanged document. Export creates no document history. Browser, baseline, and release command logs are `/private/tmp/voo-export-browser.log`, `/private/tmp/voo-export-baseline.log`, and `/private/tmp/voo-export-release.log`. The gate report records the tested revision in `/private/tmp/voo-export-release.json`.
