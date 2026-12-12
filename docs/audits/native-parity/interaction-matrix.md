# 原生 GPUI 编辑器交互手感矩阵

对照对象：Web 编辑器（`src/canvas/editor/`）与原生 GPUI 编辑器
（`native/gpui-editor/src/`）。本表只记录有代码或测试证据的行为；
“CLI 能改属性”不算手感通过。

验证命令（原生）：

```bash
cd native/gpui-editor && cargo test
```

## 总表

| 行为 | Web 依据 | 原生依据 | 状态 |
| --- | --- | --- | --- |
| 点选 / Shift 加选 / 框选 | `editor/move-gesture-start.js`、`editor_pointer_marquee.js`、`doc_ops_selection.js::nodeIntersectsMarquee` | `view.rs::on_mouse_down`、`click_selection`、`on_mouse_up`，`document.rs::nodes_in_rect` | 已覆盖：框选按旋转后的节点框判定；Alt+Cmd 命中栈轮换已加 |
| 四角变换 | `editor_pointer_shapes.js`、`components/editor_resize_handles.jsx` | `view.rs::resize_box` + `Handle` | 已修：Shift 锁比例、Alt 中心缩放 |
| 角点旋转 | Figma 手感（Web 由交互层处理） | `view.rs::rotation_zone`、`rotation_handle_at` | 已加四角旋转区；多选以整体选择框为中心旋转（`Document::rotate_selection`） |
| 智能对齐 / 等距吸附 | `editor/scene_snapping.js`、`shape_snapping.js` | `document.rs::snap_move`、`snap_move_to_grid`、`SpacingGuide` | 边对齐、等距与 8px 网格（Cmd/Ctrl 关闭）已覆盖 |
| Alt 测量 | `editor/alt_distance_guides.js` | `document.rs::measure_gaps`、`view.rs::alt_measures`、`hover_measure` | 已覆盖：拖拽与 Alt 悬停测量 |
| 深层选择 / 进组 | `move-gesture-start.js`（meta/ctrl）、`editor_pointer_events.js`（双击进组）、`frame-selection-unit.js` | `document.rs::hit_test`、`hit_stack`、`view.rs::cycle_hit_stack` | 已覆盖（原生选择单元是叶子层，见 §5） |
| Auto Layout | `editor/scene_auto_layout.js`、`auto-layout-reflow.js` | `document.rs::reflow`、`resize_subtree` + `--frame` | 核心流式/包裹/填充有单测；改尺寸已固定轴向并重排；旋转子节点按视觉 AABB 计尺寸 |
| 锁定 / 位置锁定 | `content_constraints.js`、`doc_ops_move.js`、`doc_ops_nodes.js` | `document.rs::is_locked`、`refuse_locked`、`set_locked`，`view.rs` 图层锁按钮 | 已覆盖：命中、框选、移动、缩放、旋转、对齐、删除、复制、排序受锁保护 |
| 撤销重做 | Web 历史栈 | `document.rs::History`（上限 200） | 已覆盖 |
| 保存重开 | — | `voo.rs::Project::open/save`、CLI `--history` | 已覆盖 |

## 逐项证据

### 1. 选择

- 原生 `click_selection`：普通点击替换选择；再次点击已选图层保留整组选择
  （便于继续拖动）；Shift 切换单个图层；空白处普通按下清空，Shift 按下保留。
- 测试：`view::tests::click_selection_matches_toggle_rules`。
- 框选：`Document::nodes_in_rect` 把框选矩形映射回节点未旋转的局部空间再比框，
  对应 Web `nodeIntersectsMarquee`（旋转/斜切时在局部坐标里判交）；矩形以外的角落
  不再误选旋转图层，旋转图层露出的部分也不会漏选。
- 测试：`document::tests::marquee_selection_uses_the_rotated_box_not_the_axis_aligned_one`、
  `document::tests::nodes_in_rect_only_returns_intersecting_visible_nodes`。
- 原生 `hit_test` 直接返回最上层叶子层，因此 Cmd/Ctrl 深层选择就是默认行为；
  Alt+Cmd 命中栈轮换见 §5。双击仍只进入文本编辑。

### 2. 四角变换与角点旋转

- 原生 `resize_box`：八个手柄；Shift 按指针变化更大的轴锁定原始比例；
  Alt 固定中心向两侧缩放；最小 1px。
- 测试：`view::tests::resize_handles_follow_alt_and_shift`（四角、Alt、Shift、最小尺寸）。
- 原生 `rotation_zone`：顶边旋转手柄 + 四角外侧 16px 区域，旋转中心为选择框中心。
- 测试：`view::tests::rotation_zones_cover_the_top_handle_and_corners`。
- 多选旋转：`rotation_handle_at` 以整体选择框命中旋转区，`Document::rotate_selection`
  让每个根节点绕选择框中心公转并累加自身旋转（子节点本地几何不动，由根节点携带）；
  Alt+,/. 的 15 度步进同样走多选路径。
- 测试：`document::tests::rotating_a_multi_selection_orbits_roots_about_the_selection_center`、
  `document::tests::rotating_a_selection_keeps_nested_children_inside_their_root`。

### 3. 智能对齐与等距吸附

- 原生 `snap_move`：对页面边缘、中心和其他图层的左/中/右、上/中/下对齐；
  等距时给出两条 `SpacingGuide`。
- 测试：`document::tests::snapping_aligns_a_moving_node_to_a_sibling_edge_and_reports_a_guide`、
  `spacing_snaps_center_a_box_between_neighbours`。
- 网格：`snap_move_to_grid` 在边/等距未命中的轴上把选择框的左/中/右、上/中/下
  对齐到最近的 8px 网格线（阈值内），与 Web `scene_snapping.js` 的矩形网格候选一致；
  移动拖拽中按住 Cmd/Ctrl 关闭，对应 Web `isSnapToGridActive` 的 meta/ctrl 行为。
- 测试：`document::tests::grid_snapping_fills_an_axis_that_no_edge_snap_claimed`、
  `document::tests::grid_snapping_is_off_for_a_non_positive_step`。

### 4. Alt 测量

- 原生 `measure_gaps` 移植 Web `computeAltDistanceGuides` 的语义：包含关系按四边测量，
  分离时测水平/垂直间隙，重叠时取重叠区中点作为标注线位置。
- 测试：`document::tests::alt_measure_reports_gaps_between_boxes`。
- 交互：移动拖拽中按住 Alt 时，将移动选择框与最近图层之间的间隙画成粉色标注线并显示数值
  （`view.rs` 绘制段 `alt_measures`）。
- 悬停：未拖拽且按住 Alt 时，`hover_measure` 用 `hit_test` 命中指针下的图层，再以
  `measure_gaps` 测量选择框与该图层，对应 Web `computeAltDistanceGuides`；指针在
  选择自身或空白处时不显示标注，松开 Alt 即清除。
- 测试：`view::tests::alt_hover_measures_the_selection_against_the_hovered_layer`。

### 5. 深层选择

- Web：Cmd/Ctrl+点击精确选择命中节点，Alt+Cmd 在命中栈中轮换；
  双击进入组（`enterGroup`）；`frame-selection-unit.js` 决定点击单元。
- 原生：`hit_test` 返回最上层叶子层，组没有命中面，所以组内子节点本来就能直接选中；
  不需要 Web 的“先进组”步骤。Frame 在无子节点命中时作为空白区目标。
- 命中栈：`Document::hit_stack` 按从上到下列出指针下所有可选层（叶子先于 Frame，
  跳过掩膜与锁定层），`cycle_hit_stack` 取当前选择之后的一层并循环回顶部；
  `on_mouse_down` 仅在 Cmd/Ctrl+Alt 时使用它，此时 Alt 也不再触发复制拖拽。
- 测试：`document::tests::hit_stack_lists_every_overlapping_layer_topmost_first`、
  `view::tests::alt_deep_click_cycles_through_the_hit_stack`。
- 结论：命中栈已覆盖；双击只在文本上进入编辑，与 Web 的进组行为不可直接类比。

### 6. Auto Layout

- 原生 `Document::reflow` 已有流式堆叠、gap/padding、主轴 fill 分配、
  cross 轴居中/拉伸、hug、wrap 等单测（`reflow_*`、`committing_an_edit_reflows_auto_layout`）。
- `--frame` CLI 可设置 `direction/gap/padding/justifyContent/alignItems/wrap/widthMode/heightMode`。
- 改尺寸：`resize_subtree` 对 Auto Layout frame 不再缩放子树，而是写入新的
  x/y/width/height，把 `widthMode`/`heightMode` 固定为 `fixed` 后立即 `reflow`，
  对应 Figma 拖动手柄时 hug 轴转为固定。手柄拖拽与 W/H 属性输入共用该路径。
- 测试：`document::tests::resizing_an_auto_layout_frame_pins_its_axes_and_leaves_children_alone`。
- 旋转子节点：Web `auto-layout-reflow.js::layoutBox` 用子节点的轴对齐视觉包围盒（AABB）
  占位，而不是未旋转的存储框；原生 `LayoutChild::visual_size` 现在同样按中心旋转换算
  AABB，`extent`/`cross_extent`（hug 尺寸、换行、填充）与摆放都用它，摆放时再抵消
  AABB 的外扩（`visual_origin`），使存储 x/y 仍表示未旋转框。
- 测试：`document::tests::reflow_reserves_a_rotated_childs_visual_bounds`、
  `document::tests::reflow_wraps_on_rotated_visual_widths`。
- 未验证：文本内容变化后的重新 hug。

### 7. 撤销重做

- 原生 `History`：一次手势一个快照；上限 200；失败编辑不入栈。
- 测试：`moving_a_frame_moves_its_descendants_and_undo_restores_them`、
  `history_drops_the_oldest_entries_past_its_limit`、`a_text_edit_session_is_one_undo_step`、
  CLI `history_undo_and_redo_reopen_consistently`（重开后 undo 等于原图层，redo 等于编辑结果）。

### 8. 锁定

- 原生 `Node::locked` / `lock_position` 读取 `locked` / `lockPosition`；
  `Document::is_locked` 让组锁覆盖子节点（对应 Web `isLockedByGroup`）。
- `hit_test` 跳过锁定节点，`nodes_in_rect` 框选不选锁定节点；移动（含子树）、
  缩放、旋转、对齐、删除、复制、层排序在 `refuse_locked` 处拒绝；`lockPosition`
  只冻结几何，删除、复制、排序仍可用（与 Web `content_constraints.js` 一致）。
- 图层面板锁按钮走 `set_locked`，该 setter 不受锁限制，锁定层总能解锁。
- 测试：`hit_testing_skips_locked_layers_and_locked_groups`、
  `a_locked_layer_refuses_edits_until_unlocked`、
  `a_position_lock_freezes_geometry_but_allows_structure_edits`。

### 9. 保存重开

- `Project::save` 先写临时文件再重命名；`open` 重新校验结构与父级顺序。
- 测试：`instance_variants_and_overrides_survive_a_voo_round_trip`、
  `switching_pages_synchronizes_the_scene_in_both_directions`、CLI 的
  `history_undo_and_redo_reopen_consistently`。

## 未证明 / 限制

- 本矩阵是代码与单测级证据，**不证明 GPU 窗口下的专业手感**；当前机器无法在
  Windows session 0 打开 DirectX 窗口，帧时间与真实指针手感仍需在有桌面会话的机器上验证。
- 双击进组在原生没有对应步骤：命中测试直接返回组内子节点，只有 Frame 空白区
  会选中 Frame 本身。
