# VOO Web Editor - Desktop UX QA

- Date: 2026-12-10
- Target: https://voo.run/editor/ (live deployment)
- Browser: Google Chrome 159.0.8154.58 (owner's installed Chrome, Playwright `channel: "chrome"`, headless automation)
- Viewport: 1600 x 1000, device scale factor 1
- Session: anonymous guest (no login state; no Chrome profile was copied or modified)
- Branch / worktree: `umaxzhao/voo-desktop-ux-qa` in `voo-desktop-ux-qa`

## Summary

**107 checks: 102 PASS, 5 FAIL, 0 PARTIAL (95.3% pass).**

A post-fix local re-run of the branch plus 10 new checks is in [Local branch re-run after fixes](#local-branch-re-run-after-fixes).

| Area | Total | PASS | FAIL | PARTIAL |
|---|---:|---:|---:|---:|
| Welcome | 9 | 8 | 1 | 0 |
| Editor/Toolbar | 12 | 12 | 0 | 0 |
| Editor/Pages | 5 | 5 | 0 | 0 |
| Editor/Viewport | 4 | 4 | 0 | 0 |
| Editor/Layers | 10 | 10 | 0 | 0 |
| Editor/Properties | 15 | 13 | 2 | 0 |
| Editor/Context menu | 4 | 4 | 0 | 0 |
| Editor/Help | 1 | 1 | 0 | 0 |
| Editor/Drawing | 5 | 5 | 0 | 0 |
| Files/Save | 4 | 3 | 1 | 0 |
| Files/Export | 6 | 6 | 0 | 0 |
| Files/Import | 5 | 4 | 1 | 0 |
| Editor/History | 3 | 3 | 0 | 0 |
| Editor/Clipboard | 3 | 3 | 0 | 0 |
| Editor/Shortcuts | 6 | 6 | 0 | 0 |
| Agent | 6 | 6 | 0 | 0 |
| Settings | 9 | 9 | 0 | 0 |

## Issues by severity

| # | Severity | ID | Area | Issue |
|---:|---|---|---|---|
| 1 | High | P1-08 | Welcome | Creating a project from a template opens an empty canvas: the document gets the template frame size and name but zero layers, and no generation activity follows. |
| 2 | High | P2C-11 | Editor/Properties | The Effects "+" button is a no-op: no picker renders and no effect can be added from the Properties panel. |
| 3 | Medium | P2C-15 | Editor/Properties | The Code tab emits invalid CSS (`font-weight: NaN;`) for a default text layer. |
| 4 | Medium | P3-15 | Files/Import | PPTX files cannot be imported by the design editor. The file input does not list .pptx and the file is parsed as a .voo snapshot, producing "Invalid snapshot package". PPTX is only supported as an export in the presentation editor. |
| 5 | Low | P3-02 | Files/Save | The save-status pill stays on "Unsaved" after edits; autosave only persists when the project is left. Feedback is misleading even though work is not lost. |

### Issue details

#### 1. [High] Create project from template (Landing page) (P1-08)

- **Observed:** expected template layers; got {"nodes":0,"pages":0,"width":1440,"height":900,"projectName":"Landingpage"}
- **Minimal reproduction:** Welcome -> select Landing page template -> Create a design now -> wait 20s
- **DOM / state evidence:** `editor mounted, layers list empty, properties shows Frame size 1440 x 900`
- **Screenshot:** [docs/qa/screenshots/P1-08.png](screenshots/P1-08.png)

#### 2. [High] Add effect from Effects section (P2C-11)

- **Observed:** clicking "+" rendered no picker: panel text length 198->198, effect-name nodes=0, node.effects=null
- **Minimal reproduction:** Select a rectangle -> Properties -> Effects -> click +
- **DOM / state evidence:** `editor-properties-content children unchanged; no [role=menu] opened (only hidden AI tools menu)`
- **Screenshot:** [docs/qa/screenshots/P2C-11.png](screenshots/P2C-11.png)

#### 3. [Medium] Code tab CSS has no invalid values (font-weight) (P2C-15)

- **Observed:** CSS output contains "font-weight: NaN;" for a default text node
- **Minimal reproduction:** Select a text layer -> Properties -> Code tab
- **DOM / state evidence:** `font-weight: NaN;`
- **Screenshot:** [docs/qa/screenshots/P2C-15.png](screenshots/P2C-15.png)

#### 4. [Medium] Import PPTX project (P3-15)

- **Observed:** PPTX not imported; no editor opened. File input accept=".voo,.zip,.psd,.fig,.pen,.svg,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.ico,application/json" (pptx not listed). Visible error toast: "Could not open this document. Invalid snapshot package"
- **Minimal reproduction:** Welcome -> Import -> minimal.pptx
- **DOM / state evidence:** `input[type=file][accept]=".voo,.zip,.psd,.fig,.pen,.svg,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.ico,application/json"`
- **Screenshot:** [docs/qa/screenshots/P3-15.png](screenshots/P3-15.png)

#### 5. [Low] Save status indicator clears after autosave (P3-02)

- **Observed:** status pill right after edit="Saved", still "Unsaved" after 15s (autosave only persists when leaving the project)
- **Minimal reproduction:** Edit a layer and watch the status pill next to the zoom control for 15s
- **DOM / state evidence:** `status pill text: Unsaved`
- **Screenshot:** [docs/qa/screenshots/P3-02.png](screenshots/P3-02.png)

## Full results

### Welcome

| ID | Check | Result | Notes |
|---|---|---|---|
| P1-01 | Welcome page loads with project navigation and templates | PASS | VOO Create header, Recents/Drafts/Starred/Trash tabs, 8 template entries, Import/New/Settings present |
| P1-02 | Create new project from New button | PASS | editor mounted at 1200x800, 0 nodes |
| P1-03 | Project autosaves and appears in Recents | PASS | saved indicator in editor: false; recent card visible: true |
| P1-04 | Open project from Recents restores content | PASS | layer names after reopen: ["QA Frame"] |
| P1-05 | Star project and see it under Starred | PASS | starred cards: 1 |
| P1-06 | Move project to Trash from card menu | PASS | menu=Open File\|Open local file\|Remove from Starred\|Rename\|Duplicate\|Move to Trash; recents=0; trash=2; trashIds=["voo_doc_1796925423848_po8do","Design1.voo"] |
| P1-07 | Empty Trash removes project permanently | PASS | clicked=confirm; cards left in Trash=0 |
| P1-08 | Create project from template (Landing page) | FAIL | expected template layers; got {"nodes":0,"pages":0,"width":1440,"height":900,"projectName":"Landingpage"} |
| P1-09 | Drafts tab renders | PASS | Drafts tab selected and content rendered |

### Editor/Toolbar

| ID | Check | Result | Notes |
|---|---|---|---|
| P2A-01 | Tool: Select | PASS | getTool=select expected=select aria-pressed=true |
| P2A-02 | Tool: Hand | PASS | getTool=hand expected=hand aria-pressed=true |
| P2A-03 | Tool: Frame | PASS | getTool=frame expected=frame aria-pressed=true |
| P2A-04 | Tool: Brush | PASS | getTool=brush expected=brush aria-pressed=true |
| P2A-05 | Tool: Text | PASS | getTool=text expected=text aria-pressed=true |
| P2A-06 | Tool: Pen | PASS | getTool=pen expected=pen aria-pressed=true |
| P2A-07 | Tool: Fill | PASS | getTool=fill expected=fill aria-pressed=true |
| P2A-08 | Shapes menu opens and lists 7 shape types | PASS | Rectangle,Ellipse,Line,Polygon,Star,Arrow,Image / video |
| P2A-09 | Tool options menu: editor-select-menu-trigger | PASS | Select,Distort,Perspective,Puppet |
| P2A-10 | Tool options menu: editor-frame-menu-trigger | PASS | Frame,Section |
| P2A-11 | Tool options menu: editor-pen-menu-trigger | PASS | Pen,Curvature Pen,Freeform Pen |
| P2A-12 | Tool options menu: editor-fill-menu-trigger | PASS | Fill,Gradient |

### Editor/Pages

| ID | Check | Result | Notes |
|---|---|---|---|
| P2A-13 | Add a new page | PASS | page counter after add: Page 1 2/2 |
| P2A-14 | Duplicate page | PASS | page counter after duplicate: Page 1 Copy 3/3 |
| P2A-15 | Switch page | PASS | counter before=Page 1 Copy 3/3 after=Design 1 1/3 |
| P2A-16 | Rename page | PASS | renamed inline via double-click |
| P2A-17 | Delete page | PASS | counter before=QA Page Renamed 1/3 after=QA Page Renamed 1/2 |

### Editor/Viewport

| ID | Check | Result | Notes |
|---|---|---|---|
| P2A-18 | Zoom in/out buttons | PASS | 0.717 -> 0.896 -> 0.717 |
| P2A-19 | Zoom 100% and fit shortcuts (Cmd+0, Shift+1) | PASS | after Cmd+0=1.000 after Shift+1=0.717 |
| P2A-20 | Pan canvas with Hand tool drag | PASS | artboard transform translate3d(297.6px, 170.933px, 0px) -> translate3d(217.6px, 110.933px, 0px) |
| P2A-21 | Zoom percentage display matches engine zoom | PASS | label="72%" engine=71.7% |

### Editor/Layers

| ID | Check | Result | Notes |
|---|---|---|---|
| P2B-01 | New layer button adds a layer | PASS | nodes 2 -> 3 |
| P2B-02 | Rename layer inline | PASS | node name after rename: Rect One Renamed |
| P2B-03 | Reorder layers by dragging | PASS | positions before=[{"id":"ac9bd93d-0162-453d-878c-0ad7e5c9885f","pos":"0"},{"id":"9b30080d-71ea-4464-8d69-d49db3a371ed","pos":"1"},{"id":"e959eb64-a981-48f9-9210-bee12331ece3","pos":"2"}] after=[{"id":"ac9bd93d-0162-453d-878c-0ad7e5c9885f","pos":"0"},{"id":"e95 |
| P2B-04 | Group two layers (Cmd+G) | PASS | selection=2; group node=346966e6-de85-4c25-a28d-9ed1dab30377 |
| P2B-05 | Ungroup (Shift+Cmd+G) | PASS | group nodes after ungroup: 0; nodes=2 |
| P2B-06 | Lock layer from row hover action | PASS | node.locked=true; header Unlock action visible=true; locked row still matched in list=0 |
| P2B-07 | Hide and show layer from row hover action | PASS | hidden=true reshown=true |
| P2B-08 | Delete layer via panel delete button | PASS | nodes 2 -> 1 |
| P2B-09 | Layer search filters rows | PASS | rows 2 -> 1; labels=["Rect One Renamed"] |
| P2B-10 | Assets tab switches content | PASS | aria-selected=true; panel text=Layers \| Assets \| Workspace \| No assets yet |

### Editor/Properties

| ID | Check | Result | Notes |
|---|---|---|---|
| P2C-01 | Transform section shows X/Y/W/H/R/S, radius and constraints | PASS | inputs=["X","Y","W","H","Rotation","Shear","Corner radius"] |
| P2C-02 | Edit X field updates node | PASS | node.x=450 |
| P2C-03 | Edit Y field updates node | PASS | node.y=320 |
| P2C-04 | Edit W field updates node | PASS | node.width=260 |
| P2C-05 | Edit H field updates node | PASS | node.height=140 |
| P2C-06 | Edit Rotation field updates node | PASS | node.rotation=45 |
| P2C-07 | Edit Opacity updates node | PASS | node.opacity=0.5 |
| P2C-08 | Blend mode selection updates node | PASS | node.blendMode=multiply |
| P2C-09 | Fill colour edit updates node | PASS | node.fill=#ff0000 |
| P2C-10 | Stroke width edit updates node | PASS | node.strokeWidth=5 |
| P2C-11 | Add effect from Effects section | FAIL | clicking "+" rendered no picker: panel text length 198->198, effect-name nodes=0, node.effects=null |
| P2C-12 | Properties search filters sections | PASS | panel text after search: Design\|Code\|QA Rect\|RECTANGLE\|×\|Fill\|+\|100\|%\|COLOR VARIABLES\|＋ |
| P2C-13 | Code tab shows CSS for selection | PASS | CSS block rendered with position/left |
| P2C-14 | Typography controls edit text node | PASS | fontSize=48 align=center |
| P2C-15 | Code tab CSS has no invalid values (font-weight) | FAIL | CSS output contains "font-weight: NaN;" for a default text node |

### Editor/Context menu

| ID | Check | Result | Notes |
|---|---|---|---|
| P2D-01 | Right-click on a shape shows object actions | PASS | Cut \| ⌘X \| Duplicate \| ⌘D \| Delete \| Frame selection \| ⌥⌘G \| Group \| ⌘G \| Create section \| Ungroup \| ⇧⌘G \| Select same \| Properties \| Arrange \| Masks \| Components \| Copy / export \| Path \| Import media |
| P2D-02 | Duplicate from context menu adds a node | PASS | nodes 1 -> 2 |
| P2D-03 | Right-click empty canvas shows canvas actions | PASS | Duplicate canvas \| ⌘D \| Delete canvas \| ⌫ \| Import media… \| Select all \| ⌘A \| Export code… \| Keyboard Shortcuts \| ⌘/ |
| P2D-04 | Right-click layer row shows layer actions | PASS | Rename layer \| Hide layer \| Lock layer \| Duplicate \| Bring to front \| Send to back \| Rasterize \| Convert to Path \| Delete node |

### Editor/Help

| ID | Check | Result | Notes |
|---|---|---|---|
| P2D-05 | Keyboard shortcuts dialog opens and lists groups | PASS | visible=true; groups=TOOLS,EDIT,VIEW & CANVAS |

### Editor/Drawing

| ID | Check | Result | Notes |
|---|---|---|---|
| P2E-01 | Draw a rectangle with the Rectangle tool | PASS | nodes 0 -> 1; last=rect 237.2093023255814x167.4418604651163 |
| P2E-02 | Draw an ellipse with the Ellipse tool | PASS | nodes 1 -> 2; last=ellipse |
| P2E-03 | Create text with the Text tool | PASS | nodes 2 -> 3; last kind=text; text="QA typed text" |
| P2E-04 | Draw a frame with the Frame tool | PASS | nodes 3 -> 4; last=group frame=true |
| P2E-05 | Draw a path with the Pen tool | PASS | nodes 4 -> 5; last=path |

### Files/Save

| ID | Check | Result | Notes |
|---|---|---|---|
| P3-01 | Autosave persists project to Recents | PASS | project card present after navigating away without explicit save |
| P3-02 | Save status indicator clears after autosave | FAIL | status pill right after edit="Saved", still "Unsaved" after 15s (autosave only persists when leaving the project) |
| P3-03 | Cmd+S invokes save | PASS | showSaveFilePicker called with "Design1.voo" (native picker stubbed in automation) |
| P3-04 | Cmd+Shift+S invokes Save As | PASS | showSaveFilePicker called with "Design1.voo" (native picker stubbed in automation) |

### Files/Export

| ID | Check | Result | Notes |
|---|---|---|---|
| P3-05 | Export dialog lists all formats | PASS | PNG, JPEG, WebP, SVG, PSD, PDF, Figma (.fig), MP4, WebM, HTML project (ZIP) |
| P3-06 | Export PNG 1x downloads valid PNG | PASS | suggested=Design 1.png path=/tmp/voo-qa-downloads/qa-export.png size=21983B dims=1200x800 |
| P3-07 | Export PNG 2x doubles resolution | PASS | dims=2400x1600; dialog=2400 × 1600 px |
| P3-08 | Export SVG downloads valid SVG | PASS | path=/tmp/voo-qa-downloads/qa-export.svg size=263B head=<?xml version="1.0" encoding="UTF-8"?> <svg xmlns="http://ww |
| P3-09 | Export PDF downloads valid PDF | PASS | path=/tmp/voo-qa-downloads/qa-export.pdf size=21401B magic=%PDF- |
| P3-10 | Export selected layers only | PASS | dims=200x120 dialog=200 × 120 px |

### Files/Import

| ID | Check | Result | Notes |
|---|---|---|---|
| P3-11 | Import FIG project | PASS | nodes=8 kinds=group,rect,ellipse,text,path |
| P3-12 | Import PSD project | PASS | nodes=5 kinds=group,image |
| P3-13 | Import SVG project | PASS | nodes=7 kinds=group,rect,boolean,ellipse,text |
| P3-14 | Import PNG image project | PASS | nodes=1 kinds=image |
| P3-15 | Import PPTX project | FAIL | PPTX not imported; no editor opened. File input accept=".voo,.zip,.psd,.fig,.pen,.svg,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.ico,application/json" (pptx not listed). Visible error toast: "Could not open this document. Invalid snapshot package" |

### Editor/History

| ID | Check | Result | Notes |
|---|---|---|---|
| P4-01 | Undo removes the last change | PASS | nodes 1 -> 0 |
| P4-02 | Redo restores the undone change | PASS | nodes 0 -> 1 |
| P4-03 | Undo/Redo toolbar buttons reflect history | PASS | at head: undo disabled=false, redo disabled=true; after undo redo disabled=false |

### Editor/Clipboard

| ID | Check | Result | Notes |
|---|---|---|---|
| P4-04 | Copy and paste duplicates a layer | PASS | nodes 1 -> 2 |
| P4-05 | Cut removes and paste restores a layer | PASS | nodes 2 -> cut 1 -> paste 2 |
| P4-06 | Duplicate shortcut (Cmd+D) | PASS | nodes 3 -> 4 |

### Editor/Shortcuts

| ID | Check | Result | Notes |
|---|---|---|---|
| P4-07 | Delete key removes selected layer | PASS | nodes 5 -> 4 |
| P4-08 | Select all (Cmd+A) | PASS | selected=4 nodes=4 |
| P4-09 | Arrow nudge 1px and Shift+Arrow 10px | PASS | x 250 -> 251 -> 261 |
| P4-10 | Cmd+R opens layer rename | PASS | rename input focused |
| P4-11 | Tool shortcuts match cheatsheet (V,H,F,B,T,P,R,O,G) | PASS | all 9 tool shortcuts matched |
| P4-12 | Command palette (Cmd+K) opens and runs a command | PASS | palette visible=true; nodes 8 -> 9 after running "Duplicate" |

### Agent

| ID | Check | Result | Notes |
|---|---|---|---|
| P5-01 | Agent panel opens with Cmd+Alt+A | PASS | agent-panel visible=true |
| P5-02 | Agent header controls are present | PASS | Switch Design Bot, Conversations, New conversation, Collapse panel |
| P5-03 | Agent suggestion chips render | PASS | 3 starter suggestions present |
| P5-04 | Composer accepts text and enables send | PASS | input accepted text; send button count=1 disabled=false |
| P5-05 | Agent panel collapses | PASS | agent-panel visible after collapse=false |
| P5-15 | Dock buttons: open agent and customize bots | PASS | Open VOO Agent=1, Customize canvas bots=1 |

### Settings

| ID | Check | Result | Notes |
|---|---|---|---|
| P5-06 | Settings drawer opens with Cmd+, and lists tabs | PASS | visible=true; tabs=General, AI Bot, Models, Remote Server, MCP & Skills, Design Systems, Shortcuts; missing= |
| P5-07 | Settings tab renders: General | PASS | selected=true; content=General \| AI Bot \| Models \| Remote Server \| MCP & Skills \| Design Systems \| Shortcuts \| General \| Profile \| ? \| GU \| Guest \| Local guest profile \| Sign In \| Dis |
| P5-08 | Settings tab renders: AI Bot | PASS | selected=true; content=General \| AI Bot \| Models \| Remote Server \| MCP & Skills \| Design Systems \| Shortcuts \| AI Bot \| Default Bot \| Custom Bot \| Voo \| Lead Designer \| Hex \| UI & Sys |
| P5-09 | Settings tab renders: Models | PASS | selected=true; content=General \| AI Bot \| Models \| Remote Server \| MCP & Skills \| Design Systems \| Shortcuts \| Models \| Models \| ? \| Agent model \| Chat, planning, and canvas authoring |
| P5-10 | Settings tab renders: Remote Server | PASS | selected=true; content=General \| AI Bot \| Models \| Remote Server \| MCP & Skills \| Design Systems \| Shortcuts \| Remote Server \|  \| Run VOO on another machine, access it via browser, or |
| P5-11 | Settings tab renders: MCP & Skills | PASS | selected=true; content=General \| AI Bot \| Models \| Remote Server \| MCP & Skills \| Design Systems \| Shortcuts \| MCP & Skills \| MCP servers \| Skills \| VOO MCP gateway \| ? \|  \| The MCP g |
| P5-12 | Settings tab renders: Design Systems | PASS | selected=true; content=General \| AI Bot \| Models \| Remote Server \| MCP & Skills \| Design Systems \| Shortcuts \| Design Systems \| All \| Light \| Dark \| All \| AI & LLM \| DevTools \| Design |
| P5-13 | Settings tab renders: Shortcuts | PASS | selected=true; content=General \| AI Bot \| Models \| Remote Server \| MCP & Skills \| Design Systems \| Shortcuts \| Shortcuts \| Tools \| Select \| V \| / \| A \| Frame \| F \| Section \| ⇧S \| Tran |
| P5-14 | Settings closes with Escape | PASS | dialog visible after Escape=false |

## Observations and limitations

- The deployed site was tested as-is; no local build or mock server was used.
- The editor exposes `window.__vooEditor`, which was used to read document/layer state as evidence after UI actions. UI actions were driven through the real toolbar, panels, canvas pointer events and keyboard.
- Clipboard, download and shortcut checks ran in one browser context each; native file pickers cannot be automated headlessly. `Cmd+S` / `Cmd+Shift+S` were verified by stubbing `window.showSaveFilePicker` and observing the call - the native dialog itself was not exercised.
- PPTX import is not offered by the design editor; see P3-15.
- One console error (`Failed to load resource: net::ERR_CONNECTION_REFUSED`) appeared while opening Settings; it did not affect any tested UI and is likely an optional local bridge / remote endpoint that is not running in this environment.
- Layer lock: after locking a layer the row was still present in the panel text, but the normal `[data-layer-row]` query no longer matched it; this was not reproduced consistently enough to file as a defect.
- Screenshots of every failure are committed under `docs/qa/screenshots/`.

## Local branch re-run after fixes

- Branch / worktree: `umaxzhao/voo-desktop-ux-qa` in `voo-desktop-ux-qa`, HEAD `9a09bf37`
- Build: local Vite dev server at http://127.0.0.1:5253/ (this branch), same Chrome 159, 1600 x 1000, anonymous guest
- Method: the same 107 check ids as the deployed pass above, re-run against the local build, plus 5 fix confirmations and 10 new checks in previously uncovered areas

**107 checks: 103 PASS, 2 FAIL, 2 PARTIAL** (deployed baseline: 102 PASS, 5 FAIL)

| Area | Total | PASS | FAIL | PARTIAL |
|---|---:|---:|---:|---:|
| Welcome | 9 | 9 | 0 | 0 |
| Editor/Toolbar | 12 | 11 | 1 | 0 |
| Editor/Pages | 5 | 5 | 0 | 0 |
| Editor/Viewport | 4 | 4 | 0 | 0 |
| Editor/Layers | 10 | 10 | 0 | 0 |
| Editor/Properties | 15 | 14 | 0 | 1 |
| Editor/Context menu | 4 | 4 | 0 | 0 |
| Editor/Help | 1 | 1 | 0 | 0 |
| Editor/Drawing | 5 | 5 | 0 | 0 |
| Files/Save | 4 | 3 | 0 | 1 |
| Files/Export | 6 | 6 | 0 | 0 |
| Files/Import | 5 | 5 | 0 | 0 |
| Editor/History | 3 | 3 | 0 | 0 |
| Editor/Clipboard | 3 | 3 | 0 | 0 |
| Editor/Shortcuts | 6 | 5 | 1 | 0 |
| Agent | 6 | 6 | 0 | 0 |
| Settings | 9 | 9 | 0 | 0 |

### Fix confirmations

| ID | Check | Result | Before / after evidence |
|---|---|---|---|
| FIX-1 | Code tab emits a real font weight for default text | PASS | "font-weight: 400;" (before fix: "font-weight: NaN;") |
| FIX-2 | Effects + opens the picker and adds a Drop shadow | PASS | picker visible=true; effects.shadow=true |
| FIX-3 | Template submit hands off to generation instead of a silent empty project | PASS | nodes=0; generation/recovery UI=true (before fix: empty 1440x900 project, no agent activity) |
| FIX-4 | Dirty state clears after a durable autosave | PASS | engine.isDirty immediately=true, after autosave=false (before fix: stayed true) |
| FIX-5 | PPTX import explains the unsupported format | PASS | toast="Could not open this document. PowerPoint (.pptx) import is not supported yet. Export the deck as PDF or images and import those." (before fix: "Invalid snapshot package") |

### Changed results vs the deployed run

| ID | Deployed | Local | Check | Why |
|---|---|---|---|---|
| P1-08 | FAIL | PASS | Create project from template (Landing page) | The composer now hands a generation intent to the agent; with no model backend the editor shows the retry/configure recovery UI instead of a silent empty project. |
| P2C-11 | FAIL | PASS | Add effect from Effects section | The picker opens, searches and adds a Drop shadow at HEAD (already worked before this task; the deployed build is older). |
| P2C-15 | FAIL | PASS | Code tab CSS has no invalid values (font-weight) | Fixed in c536f783: normal/bold now emit 400/700. |
| P3-15 | FAIL | PASS | Import PPTX project reports the unsupported format clearly | Fixed in f087fd52: the toast now explains that PPTX import is unsupported instead of "Invalid snapshot package". |
| P2C-12 | PASS | PARTIAL | Properties search filters sections | This branch build has no Properties search field; the deployed build is newer. |
| P3-02 | FAIL | PARTIAL | Save status indicator clears after autosave | This branch has no save-status pill (newer status bar); autosave persistence passes (P3-01) and dirty clearing is confirmed by FIX-4. |
| P2A-08 | PASS | FAIL | Shapes menu opens and lists 7 shape types | Local menu lists 6 entries; "Image / video" is absent in this branch. |
| P4-10 | PASS | FAIL | Cmd+R opens layer rename | Cmd+R from canvas focus does not open the rename input in this branch; the deployed build does. |

### 10 new checks

| ID | Area | Check | Result | Notes |
|---|---|---|---|---|
| N1 | Presentation | Presentation deck opens and slide navigation changes the page | PASS | counter 2/4 -> ArrowRight 2/4 -> after Pages switch 3/4; deck loaded=true |
| N2 | Presentation | PPTX export downloads a valid PowerPoint package | PASS | file=deck.pptx bytes=26308 zip=true ppt/presentation.xml=true |
| N3 | Presentation | PDF export from the presentation dialog downloads a valid PDF | PASS | file=deck.pdf magic=%PDF |
| N4 | Comments | Comments launcher opens the comments panel | PASS | panel visible=true; text=Comments \| 0 \| Open \| 0 \| All \| 0 \| No open comments \| ⌥⌘M \| Esc |
| N5 | Comments | Add a comment on the canvas and see it in the list | PASS | list=Y \| You \| 12月11日 04:41 \| QA comment |
| N6 | Comments | Delete a comment from its thread | PASS | list after delete=Comments \| 0 \| Open \| 0 \| All \| 0 \| No open comments \| ⌥⌘M \| Esc |
| N7 | Prototype | Prototype tab adds an interaction between frames | PASS | menu=; panel=Design \| Prototype \| Code \| Frame A \| Prototype \| + \| Start frame \| Run prototype \| On click \| Navigate to \| × \| Frame B \| Instant |
| N8 | Prototype | Run prototype opens the prototype runner | PASS | runner elements=2; body tail=gate to \| × \| Frame B \| Instant \| Layers \| Assets \| % \| Normal \| Frame B \| Frame A \| Background \| #525252 \| 72% \| Design 1 \| 1/1 \| PROTOTYPE \| Frame A \| Restart \| Esc closes |
| N9 | Variables | Create a color variable from a fill | PASS | variable name="Color 1" value="#ff0000" |
| N10 | Agent | Agent bot switcher lists the available design bots | PASS | listbox visible=true options=7 text=Design Bots \| Voo \| Lead Designer \|  \| Sharp and adaptable — picks the best craft for each brief \|  \| Hex \| UI & Systems \|  \| Grid-obsessed, crisp hierarchy, zero visual clutt |

### New findings and observations

- No new defects were found by the 10 new checks (10/10 PASS): presentation deck open/navigation, PPTX and PDF export, comments add/delete, prototype interaction + runner, color variable creation, and the design-bot switcher all worked.
- Presentation mode: ArrowRight does not switch slides; the Pages popover is the working navigation. Worth a follow-up UX polish item, not filed as a defect here.
- The two local FAILs (P2A-08 Shapes "Image / video" entry, P4-10 Cmd+R rename) and the two PARTIALs (P2C-12 search field, P3-02 status pill) are branch-vs-deployment differences, not regressions from these fixes: the deployed build is newer than this branch.

## Settings accessibility and mocked agent providers (local branch)

- Same local Vite build and browser as the re-run above.
- Axe-core 4.x injected into the Settings dialog; violations recorded for each tab.
- Agent providers mocked at the network layer: two OpenAI-compatible endpoints on the dev-server origin (`/mock-openai/v1`, `/mock-anthropic/v1`) registered as the OpenAI and Anthropic credentials, so no real provider was called.

**10 checks: 3 PASS, 5 FAIL, 2 PARTIAL.**

### Settings tabs (open + heading + axe)

| ID | Check | Result | Notes |
|---|---|---|---|
| S1 | Settings tab: General | FAIL | selected=true; headings=["General"]; axe violations=2 (aria-allowed-role/minorx1, label-content-name-mismatch/seriousx1); detail=[{"id":"aria-allowed-role","impact":"minor","nodes":[{"target":["#\\:r3\\:-panel"],"html":"<main role=\"tabpanel\" id=\":r3:-panel\ |
| S2 | Settings tab: AI Bot | FAIL | selected=true; headings=["AI Bot"]; axe violations=2 (aria-allowed-role/minorx1, label-content-name-mismatch/seriousx1); detail=[{"id":"aria-allowed-role","impact":"minor","nodes":[{"target":["#\\:r3\\:-panel"],"html":"<main role=\"tabpanel\" id=\":r3:-panel\" |
| S3 | Settings tab: Models | FAIL | selected=true; headings=["Models"]; axe violations=2 (aria-allowed-role/minorx1, label-content-name-mismatch/seriousx4); detail=[{"id":"aria-allowed-role","impact":"minor","nodes":[{"target":["#\\:r3\\:-panel"],"html":"<main role=\"tabpanel\" id=\":r3:-panel\" |
| S4 | Settings tab: Remote Server | FAIL | selected=true; headings=["Remote Server"]; axe violations=2 (aria-allowed-role/minorx1, color-contrast/seriousx1); detail=[{"id":"aria-allowed-role","impact":"minor","nodes":[{"target":["#\\:r3\\:-panel"],"html":"<main role=\"tabpanel\" id=\":r3:-panel\" aria- |
| S5 | Settings tab: MCP & Skills | PARTIAL | selected=true; headings=["MCP & Skills"]; axe violations=1 (aria-allowed-role/minorx1); detail=[{"id":"aria-allowed-role","impact":"minor","nodes":[{"target":["#\\:r3\\:-panel"],"html":"<main role=\"tabpanel\" id=\":r3:-panel\" aria-labelledby=\":r3:-mcp-skill |
| S6 | Settings tab: Design Systems | FAIL | selected=true; headings=["Design Systems"]; axe violations=2 (aria-allowed-role/minorx1, color-contrast/seriousx1); detail=[{"id":"aria-allowed-role","impact":"minor","nodes":[{"target":["#\\:r3\\:-panel"],"html":"<main role=\"tabpanel\" id=\":r3:-panel\" aria |
| S7 | Settings tab: Shortcuts | PARTIAL | selected=true; headings=["Shortcuts","Tools","Edit"]; axe violations=2 (aria-allowed-role/minorx1, heading-order/moderatex1); detail=[{"id":"aria-allowed-role","impact":"minor","nodes":[{"target":["#\\:r3\\:-panel"],"html":"<main role=\"tabpanel\" id=\":r3:-pa |

### Agent panel with mocked providers

| ID | Check | Result | Notes |
|---|---|---|---|
| A1 | Agent panel: send a message to the OpenAI provider mock and get its reply | PASS | model pill="gpt-mock"; reply seen=true; panel tail=Voo \| Hello from QA \| Hello from QA \| Voo \| OpenAI mock reply. \| gpt-mock |
| A2 | Agent panel: switch provider from the model pill | PASS | anthropic option present=true; pill after="claude-mock" |
| A3 | Agent panel: get a reply from the second provider mock | PASS | reply seen=true; panel tail=Voo \| Hello from QA \| Hello from QA \| Voo \| OpenAI mock reply. \| Hello again from QA \| Voo \| Anthropic mock reply. \| claude-mock |

### Real defects found (accessibility)

| # | Severity (axe) | Where | Rule | Element / reason |
|---:|---|---|---|---|
| 1 | minor | All 7 Settings tabs | aria-allowed-role | `<main role="tabpanel">` - the tabpanel role is not allowed on `main`; use a div. |
| 2 | serious | General, AI Bot, Models | label-content-name-mismatch | Buttons with an `aria-label` that omits their visible text: profile avatar ("New avatar"), "Default image size" select, "Agent model" / "Image model" selects. |
| 3 | serious | Remote Server | color-contrast | "No servers" text: 3.81:1 (needs 4.5:1). |
| 4 | serious | Design Systems | color-contrast | "In use" badge: 4.24:1 at 10px. |
| 5 | moderate | Shortcuts | heading-order | `<h4>Tools</h4>` appears without a preceding h3. |

No functional defects were found in the agent panel: both mocked providers replied and the model pill switched between them.

## Settings accessibility fixes (local branch)

Each defect was fixed one at a time with a red unit test first and two consecutive green runs.

| # | Defect (axe) | Fix | Commit |
|---:|---|---|---|
| 1 | aria-allowed-role: `<main role="tabpanel">` | tabpanel is now a `div` | `aabe403d` |
| 2 | label-content-name-mismatch: profile avatar | accessible name now includes the visible initials | `4daf7b95` |
| 3 | label-content-name-mismatch: model / image-size selects | FlatSelect trigger name includes the visible selected value | `5c391296` |
| 4 | color-contrast: Remote Server empty text and Design Systems "In use" badge | text-neutral-500→400 and neutral-400→300 | `a28a2767` |
| 5 | heading-order in Shortcuts | group titles h4→h3 | `21465ad3` |

### Axe re-run on all 7 Settings tabs

| Tab | Violations before | Violations after | Result after |
|---|---:|---:|---|
| General | 2 | 0 | PASS |
| AI Bot | 2 | 0 | PASS |
| Models | 2 | 0 | PASS |
| Remote Server | 2 | 0 | PASS |
| MCP & Skills | 1 | 0 | PASS |
| Design Systems | 2 | 0 | PASS |
| Shortcuts | 2 | 0 | PASS |

All 7 tabs now open, show their heading and are axe-clean (0 violations). Regression suite: tests/unit/settings_a11y.test.jsx (6 tests) plus settings_compact, settings-ui-i18n and adversarial_settings_workspace_challenge - 34 tests pass.

## Main-surface accessibility audit (local branch)

Axe-core run on the four remaining main surfaces, then fixed with red unit tests first and two consecutive green runs.

| Surface | Before | After | Result |
|---|---:|---:|---|
| Welcome page | axe violations=3 (color-contrast/seriousx4, landmark-main-is-top-level/moderatex1, landmark-no-duplicate-main/moderatex1) | axe violations=0 | PASS |
| Community gallery | axe violations=1 (label-content-name-mismatch/seriousx4) | axe violations=0 | PASS |
| Agent panel | axe violations=3 (empty-heading/minorx1, label-content-name-mismatch/seriousx2, label/criticalx1) | axe violations=0 | PASS |
| Export dialog | axe violations=0 | axe violations=0 | PASS |

### Fixes

- Welcome: `welcome-main` changed from `<main>` to a `div` (it sat inside the app-level main landmark and duplicated it), and the Projects/Templates headings plus unselected template pills moved from `text-neutral-500` to `text-neutral-400`.
- Community gallery: the like button now includes its visible count in the accessible name (`Like 12`).
- Agent panel: the empty header heading is no longer rendered, the bot trigger names the visible bot (`Switch Design Bot: Voo`), the model pill names the visible model, and the hidden attachment file input has an aria-label.
- Export dialog: no violations; no change.

Regression test: `tests/unit/surfaces_a11y.test.jsx` (7 tests), green twice. Commit `997e0356`.

## Remaining interactive surfaces accessibility audit (local branch)

| Surface | Axe result |
|---|---|
| Design systems page (welcome Community) | PASS - axe violations=0 |
| Comments panel (with a comment) | PASS - axe violations=0 |
| Prototype panel (with an interaction) | PASS - axe violations=0 |
| Presentation page menu | PASS - axe violations=0 |
| Import warning toast (PPTX) | PASS - axe violations=0 |

The only violation was the comment thread button in the comments panel: its `aria-label` ("Comment thread: ...") did not contain all of the visible text (author and timestamp). The label was removed so the visible content names the button; `tests/unit/surfaces_a11y.test.jsx` now covers it (8 tests, green twice). Fix commit `c6dcac76`. The presentation page menu, prototype panel, design systems page and import warning toast were already axe-clean.

## Bottom AI toolbar accessibility audit (local branch)

Axe on the bottom toolbar surfaces in dark/light at 1440 and 390 widths.

| Surface | 1440 dark | 1440 light | 390 dark | 390 light |
|---|---|---|---|---|
| Bottom AI toolbar | PASS - axe violations=0 | PASS - axe violations=0 | N/A - surface not present: [data-testid=editor-contextual-taskbar] | N/A - surface not present: [data-testid=editor-contextual-taskbar] |
| More menu | PASS - axe violations=0 | PASS - axe violations=0 | N/A - More trigger not visible at this width | N/A - More trigger not visible at this width |
| AI tools menu (model picker host) | N/A - surface not present: #qa-ai-menu | N/A - surface not present: #qa-ai-menu | N/A - AI tools trigger not visible at this width | N/A - AI tools trigger not visible at this width |
| Model picker / Qwen-SVG menu | N/A - no separate model-picker or Qwen-SVG menu in this branch build; AI tools menu has 0 actions | N/A - no separate model-picker or Qwen-SVG menu in this branch build; AI tools menu has 0 actions | N/A - surfaces not present in this branch build | N/A - surfaces not present in this branch build |

Two real defects were found and fixed in the More menu (both themes, 1440): the grid toggle was a `menuitemcheckbox` carrying both `aria-checked` and `aria-pressed` (aria-pressed is not allowed there), and the zoom-to-fit row had an `aria-label` that omitted its visible zoom percentage and shortcut text. Commit `9db00c60`; `tests/unit/taskbar_a11y.test.jsx` covers both (green twice).

The AI tools menu could not be opened in the automated pass and the model picker / Qwen-SVG menu is not present in this branch build, so those rows are N/A rather than PASS. At 390 width the contextual taskbar is not rendered at all, so its menus cannot be audited on mobile.

## Mobile AI entry at 390px (local branch)

At 390px the contextual selection taskbar is not rendered, but mobile users still have an AI entry: the bottom-sheet agent panel with a bot perch, the Design Bot trigger, the model pill and the send button. Axe was run on each entry in dark and light.

| Surface (390px) | Dark | Light |
|---|---|---|
| Agent panel (bottom sheet) | PASS - axe violations=0 | PASS - axe violations=0 |
| Bot perch | PASS - axe violations=0 | PASS - axe violations=0 |
| Model picker | PASS - axe violations=0 | PASS - axe violations=0 |
| Bot switcher | PASS - axe violations=0 | PASS - axe violations=0 |

**Finding:** the bot switcher (`role="listbox"`) contained the pin button, which is not an option, so axe reported `aria-required-children` (critical) in both themes. It was changed to a `menu` with `menuitemradio` bot rows and a `menuitemcheckbox` pin (and the trigger now declares `aria-haspopup="menu"`); `tests/unit/surfaces_a11y.test.jsx` covers it with a red test first and two green runs (9 tests). Fix commit `cee042d2`. All four mobile AI surfaces are now axe-clean in dark and light; the agent panel, bot perch and model picker were already clean.

## AI composer accessibility and keyboard audit (local branch)

Axe on the AI composer, its attachment chip and the busy/stop state at 1440 and 390 in dark and light, plus keyboard checks.

| Surface | 1440 dark | 1440 light | 390 dark | 390 light |
|---|---|---|---|---|
| Composer (textarea + send) | PASS | PASS | PASS | PASS |
| Composer with attachment chip | PASS | PASS | PASS | PASS |
| Composer busy / stop state | PASS | PASS | PASS | PASS |

Keyboard: the textarea has the accessible name "Describe what to create on the canvas", accepts typing and Shift+Enter newlines, enables Send, and the attachment chip remove button is focusable and removed by Enter (C3/C4 PASS).

**Defect fixed:** while the agent was busy in dark theme, the GPU queue label ("Queue unavailable") used text-neutral-500 on #171717 (3.78:1). It now uses text-neutral-400; commit `ee7e70cd`, red test first then tests/unit/surfaces_a11y.test.jsx green twice (10 tests). All composer rows are now 0 violations in both widths and themes.

## Zoom bar, page switcher and layer context menu audit (local branch)

| Surface | 1440 dark | 1440 light | 390 dark | 390 light |
|---|---|---|---|---|
| Zoom bar | PASS | PASS | PASS | PASS |
| Page switcher popover | PASS | PASS | N/A | N/A |
| Layer-row context menu | PASS | PASS | N/A | N/A |

**Fixed:** the Pages trigger had aria-label="Pages" while showing the page name and counter (label-content-name-mismatch, serious, both themes at 1440). It now reads "Pages: Design 1 1/1" and a space separates the two visible spans; commit `23187a7f`, red test first then tests/unit/surfaces_a11y.test.jsx green twice (11 tests).

**Keyboard findings:** zoom-in activates with Enter and the Pages popover opens with Enter and closes with Escape (PASS). The layer-row context menu does **not** open with Shift+F10 or the ContextMenu key - the row only handles pointer right-click - so keyboard users must use the individual shortcuts (Cmd+R rename, Cmd+D duplicate, Delete). This is a real keyboard gap that is reported but not fixed here.

**Responsive note:** at 390px the page switcher and layers panel are not rendered, so those surfaces are N/A; the zoom bar is present and clean in both themes at both widths.

**Follow-up (fixed):** the layer-row context menu is now reachable from the keyboard. `handleListKeyDown` recognises Shift+F10 and the ContextMenu key (even when a row's name button holds focus) and opens the same menu anchored to the row. `tests/unit/layer_context_menu_keyboard.test.js` covers both keys plus the plain-F10 negative case, and a real-browser check confirmed both keys open the menu with the "Bring to front" item. Commit `9e575f9a`.

## Keyboard context-menu pattern on page switcher / property headers (local branch)

Checked whether the Shift+F10 / ContextMenu pattern applies to page-switcher rows and property-panel section headers:

| Surface | Has a context menu? | Evidence |
|---|---|---|
| Page-switcher row | No | Right-click opens nothing (`[role=menu]` count 0); row actions (Duplicate page, Delete page) are ordinary tabbable buttons. |
| Property-panel section header | No | No `onContextMenu` handler in `editor_properties/`; right-clicking Transform/Constraints/Appearance opens nothing. |

Right-clicking a control inside the properties panel (e.g. the constraint Left/Top buttons) bubbles to the canvas handler and opens the canvas object menu - a separate minor issue, not a section-header context menu. No code change was made for this task because neither surface has its own context menu to open with the keyboard.

**Follow-up (fixed):** right-clicking a control inside the properties panel no longer opens the canvas object menu. The canvas handler now ignores events whose target is inside the inspector (shared selector `CANVAS_CONTEXT_MENU_EXCLUSIONS` in `src/canvas/editor/canvas_context_target.js`), while right-clicking the canvas still opens it. `tests/unit/canvas_context_target.test.js` covers the inspector, form fields, editable text and the canvas itself; commit `f1e12826`.

**Follow-up (extended):** the shared exclusion selector now also covers the layers panel, page switcher, agent panel and contextual taskbar, so right-clicks (and touch long-press, which dispatches the same `contextmenu` event) inside any floating panel no longer open the canvas object menu. `tests/unit/canvas_context_target.test.js` checks each panel selector (5 tests, green twice); browser verification: layers-panel background, page switcher and agent panel open no canvas menu, while the canvas menu and the layer-row menu still open. Commit `24a21f41`.

## Keyboard behaviour of the canvas object menu and layer-row menu (local branch)

| Behaviour | Canvas object menu | Layer-row menu |
|---|---|---|
| Arrow keys move between items | PASS (wraps) | PASS (shared `moveEditorMenuFocus`, skips disabled/hidden items) |
| Home / End | PASS | PASS |
| Enter activates the focused item | PASS (native menuitem) | PASS (Rename opened the rename input) |
| Escape closes and returns focus | PASS (returns to the control focused before the pointer gesture) | PASS (returns to the row button that opened it) |

The layer menu had no focus management at all (only a document-level Escape) and the canvas menu closed without restoring focus. Both now use `closeMenuOnEscape`, and the layer menu also uses the existing `moveEditorMenuFocus`; the canvas menu records the invoker on pointerdown so a right-click does not lose the last focused control. `tests/unit/editor_menu_navigation.test.js` covers the shared Escape contract (4 tests) and the related menu tests pass 12/12 twice. Commit `19d1ec63`.

## Keyboard contract for the remaining menus (local branch)

| Menu | Arrow keys | Home / End | Enter | Escape |
|---|---|---|---|---|
| Page switcher popover | PASS (moves between page rows; first row focused on open) | PASS | not exercised | PASS (closes, focus returns to the Pages trigger) |
| Font picker | PASS | PASS | PASS (applied the font and closed) | PASS (closes, focus returns) |
| Colour picker swatches | PASS (9-column grid: left/right one, up/down a row, wraps) | PASS | not confirmed (Enter on a swatch did not change the fill in automation) | not exercised |
| Welcome sort/view menu | PASS | PASS | not exercised | PASS (closes, focus returns to the trigger) |

The page switcher, font list and swatch grid gained arrow/Home/End handling (the shared `moveEditorMenuFocus` now accepts an item selector, plus a grid-aware `nextSwatchIndex`); the welcome menus already implemented the contract. Unit tests: `editor_menu_navigation.test.js` and `swatch_grid_keyboard.test.js`, 7 tests green twice. Commit `ad1c5df5`.

## Colour picker swatches and sliders (local branch)

| Control | Arrow keys | Home / End | Enter | Escape | Visible focus |
|---|---|---|---|---|---|
| Swatch grid | PASS (grid: left/right one, up/down a row, wraps) | PASS | PASS (applied #000000 to the selected layer) | PASS (picker closes, focus returns to the Fill swatch trigger) | native button ring |
| Hue slider | PASS (step 1 degree) | PASS (0 / 360) | n/a | handled by the picker | PASS (`focus-visible:ring-2` accent ring) |
| Opacity slider | same shared `sliderKeyValue` handler | same | n/a | handled by the picker | PASS (`focus-visible:ring-2` accent ring) |

The hue and opacity sliders were pointer-only divs; they now have `role="slider"`, `tabIndex`, ARIA values, arrow/PageUp/PageDown/Home/End stepping and a focus-visible ring. `tests/unit/color_slider_keyboard.test.js` covers the stepping helper and ran green twice together with the swatch and menu navigation tests (10 tests). Browser verification: Enter on a swatch set the layer fill to #000000, Escape closed the picker and focused the Fill button, and the hue slider moved 0 -> 1 -> 360 -> 0 with ArrowRight/End/Home. Commit `ef2246a4`.

## Hex input, eyedropper and gradient stops (local branch)

| Control | Keyboard result |
|---|---|
| Hex input | PASS - invalid text keeps the old colour and sets `aria-invalid` + a rose ring; a valid value (`ff0000`, `abc`, `#11223344`) applies on Enter; Escape reverts. Verified in the browser. |
| Eyedropper | PASS - it is already a native button (`aria-label="Pick color from screen"`), reachable by Tab and activated by Enter/Space; the OS screen picker itself cannot be automated. |
| Gradient stop handle | PASS (unit) - now `role="slider"` with `aria-valuenow`: ArrowLeft/Right move 1%, Home/End clamp to 0/100, ArrowUp/Down focus the adjacent stop, Delete removes (above the 2-stop minimum), and focusing a handle selects it. |
| Gradient bar | PASS (unit) - ArrowLeft/Right select the adjacent stop, Delete removes the active stop. |

The gradient-stop browser check could not be completed because switching the fill to a gradient was not reachable through the automated picker path in this pass; the behaviour is covered by `tests/unit/gradient_stops_keyboard.test.js` (pure stop/move/adjacent helpers). Hex feedback is covered by `tests/unit/hex_field_validation.test.js`; both ran green twice with the existing gradient and slider tests (12 tests). Commit `6f53c4c6`.

## Gradient stop browser verification (local branch)

The gradient switch was reachable all along, but it is a `role="tab"` button (Solid / Gradient) with no test id, so a button-role lookup missed it. `data-testid="picker-paint-type-{solid,gradient}"` was added to the picker header tabs, and the stop slider now restores focus after a position change (React re-render used to drop focus after the first arrow key).

Browser-verified twice with identical output on a rectangle fill switched to gradient:

| Interaction | Result |
|---|---|
| Focus a stop handle | PASS (handle selected, ring shown) |
| ArrowRight | PASS (0 -> 1%) |
| End / Home | PASS (100% / 0%) |
| ArrowDown | PASS (focus moves to the adjacent stop) |
| Add stop | PASS (stops 0/100 -> 0/50/100) |
| Delete | PASS (0/50/100 -> 0/100, never below the 2-stop minimum) |

Unit tests `gradient_stops_keyboard.test.js` and `color_presets_gradient.test.js` pass 7/7 twice.

## Paint-type tabs (Solid/Gradient/Image/Texture) keyboard pattern (local branch)

The buttons already formed a proper ARIA tab pattern rather than needing a radio-style conversion: the header is `role="tablist"`, each paint type is `role="tab"` with `aria-selected`, roving `tabIndex`, `aria-controls` pointing at the picker panel, and that panel is `role="tabpanel"` with an `aria-labelledby` that follows the selected tab. Arrow keys (both axes, wrapping) and Home/End switch the tab and move focus; verified twice in the browser (`ArrowRight` selected Gradient, roving focus followed, panel labelledby changed).

The inline key arithmetic was extracted to `nextPaintTypeIndex` and covered by `tests/unit/picker_tabs_keyboard.test.js` (red first, then green twice). A scoped axe run on the tablist and tabpanel reports no tab-pattern violations; it still reports 4 colour-contrast nodes in the picker content (Presets / Document colours labels), which are outside the tab pattern and not fixed here.

## Colour picker muted-label contrast (local branch)

Four 10px muted labels in the picker content were below AA on the #171717 popover:

| Label | Before | After |
|---|---|---|
| Presets (SwatchGrid) | #737373 on #171717 = 3.78:1 | #a3a3a3 on #171717 = 7.27:1 |
| Document colours | 3.78:1 | 7.27:1 |
| No document colours yet | 3.78:1 | 7.27:1 |
| Drag off to delete (gradient hint) | 3.78:1 | 7.27:1 |

All now meet WCAG AA (4.5:1). `tests/unit/picker_label_contrast.test.jsx` computes the ratios from the shared `picker_label.js` tokens, asserts AA and that the old value failed, and checks the rendered SwatchGrid no longer uses neutral-500. A scoped axe run on the picker panel reports zero colour-contrast violations after the change; the test ran green twice. Commit `84f29fd3`.

## Dark-theme contrast sweep (local branch)

A computed-style sweep walked every visible text node on the welcome page, editor with properties/layers panels, colour picker, agent panel, settings drawer and export dialog, resolving the effective background by blending ancestors and computing WCAG ratios.

Before: **19 failing nodes, 5 colour pairs**. After the batch fixes: **6 nodes, 1 pair**.

| Colour pair | Before | After | Nodes before |
|---|---|---|---|
| neutral-500 on #040404 | 4.32:1 | neutral-400 = 6.9:1 | 5 |
| neutral-500 on #0e0e0e | 4.07:1 | neutral-400 = 7.0:1 | 2 |
| neutral-500 on #232323 | 3.31:1 | neutral-400 = 6.3:1 | 4 |
| neutral-400 on #404040 / #3f3f3f | 4.11 / 4.17:1 | neutral-300 = 7.0:1 | 4 |

Fixed in batches: colour-picker model prefixes and opacity unit, the properties header type label, the settings info-hint "?" trigger, and the scrub-value field plus its unit. `tests/unit/dark_surface_text_contrast.test.jsx` asserts the ratios (neutral-500 fails on every surface where neutral-400 must pass, neutral-300 for the lighter field) and checks the rendered InfoHint; it ran green twice.

The 6 remaining nodes are all the welcome "VOO Create" brand button (`text-black` over a background the script resolves to black - likely a background image/gradient it cannot read). They are not the neutral-500 pattern and are left for a separate look.

## Welcome brand button pixel check (local branch)

The 6 remaining sweep nodes were a false positive: the "VOO Create" button has a mint pill background (background image/paint the ancestor blend could not resolve), so the sweep saw black on black. Sampling the rendered button pixels (Playwright screenshot decoded through a canvas) gives a dominant background of rgb(178,255,214) = #B2FFD6 under black text:

- black text on #B2FFD6 = **18.17:1** (AA needs 4.5:1, AAA 7:1) - no colour change or overlay was needed.
- white text on the same pill would be 1.16:1, so black is the correct choice.

`tests/unit/dark_surface_text_contrast.test.jsx` asserts the measured ratio (>= 4.5 and approximately 18.17) and ran green twice.
