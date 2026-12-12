use super::super::*;
use super::{STALE, engine};

impl EditorView {
    fn check_agent(&mut self) {
        if let Some(turn) = &self.agent.pending {
            if !turn.current(self.history.document(), &self.selected)
                || self.drag.is_some()
                || self.edit_target_active()
                || self.save_conflict.is_some()
            {
                self.agent.cancel(STALE);
            }
        }
    }

    pub(in crate::view) fn blur_agent(&mut self, cx: &mut Context<Self>) {
        self.check_agent();
        if self.agent.focused {
            self.agent.focused = false;
            self.marked_range = None;
            cx.notify();
        }
    }

    fn focus_agent(&mut self, cx: &mut Context<Self>) {
        if self.agent.pending.is_some() {
            return;
        }
        if self.edit_target_active() || self.save_conflict.is_some() || self.recovery.is_some() {
            self.agent.status = "请先完成当前编辑或处理文件提示。".into();
        } else {
            self.agent.focused = true;
            self.text_caret = self.agent.draft.len();
            self.text_anchor = self.text_caret;
            self.marked_range = None;
        }
        cx.notify();
    }

    pub(in crate::view) fn toggle_agent(&mut self, cx: &mut Context<Self>) {
        self.agent.open = !self.agent.open;
        if self.agent.open {
            self.focus_agent(cx)
        } else {
            self.agent.cancel("已取消。");
            self.blur_agent(cx);
        }
        cx.notify();
    }

    fn send_agent(&mut self, cx: &mut Context<Self>) {
        if self.agent.pending.is_some() {
            self.agent.cancel("已取消，可重试。");
            cx.notify();
            return;
        }
        if self.marked_range.is_some() {
            return;
        }
        self.blur_agent(cx);
        if self.edit_target_active()
            || self.drag.is_some()
            || self.save_conflict.is_some()
            || self.recovery.is_some()
        {
            self.agent.status = "请先完成当前编辑或处理文件提示。".into();
            cx.notify();
            return;
        }
        let (serial, context, cancel) =
            match self.agent.begin(self.history.document(), &self.selected) {
                Ok(request) => request,
                Err(reason) => {
                    self.agent.status = reason;
                    cx.notify();
                    return;
                }
            };
        cx.notify();
        cx.spawn(async move |this, cx| {
            let result = cx
                .background_executor()
                .spawn(async move { engine::run(context, cancel) })
                .await;
            let _ = this.update(cx, |view, cx| {
                view.check_agent();
                view.agent
                    .finish(serial, &mut view.history, &view.selected, result);
                cx.notify();
            });
        })
        .detach();
    }

    pub(in crate::view) fn agent_key(
        &mut self,
        event: &KeyDownEvent,
        cx: &mut Context<Self>,
    ) -> bool {
        self.check_agent();
        let key = event.keystroke.key.as_str();
        if key == "escape" && self.agent.pending.is_some() {
            self.agent.cancel("已取消，可重试。");
            cx.notify();
            return true;
        }
        if !self.agent.focused {
            return false;
        }
        if self.marked_range.is_some() {
            return true;
        }
        let m = event.keystroke.modifiers;
        if m.control || m.platform {
            match key {
                "a" => {
                    self.text_anchor = 0;
                    self.text_caret = self.agent.draft.len()
                }
                "v" => {
                    if let Some(text) = cx.read_from_clipboard().and_then(|item| item.text()) {
                        let (start, end) = self.edit_caret_range(&self.agent.draft);
                        self.agent.draft.replace_range(start..end, &text);
                        self.text_caret = start + text.len();
                        self.text_anchor = self.text_caret;
                    }
                }
                _ => (),
            }
        } else {
            match key {
                "escape" => self.toggle_agent(cx),
                "enter" | "return" => self.send_agent(cx),
                "backspace" | "delete" | "left" | "right" | "home" | "end" => {
                    apply_edit_key(
                        &mut self.agent.draft,
                        &mut self.text_caret,
                        &mut self.text_anchor,
                        key,
                        m.shift,
                    );
                }
                // Printable keys and IME composition go through EntityInputHandler.
                _ => (),
            }
        }
        cx.notify();
        true
    }

    pub(in crate::view) fn agent_panel(&mut self, cx: &mut Context<Self>) -> Option<Div> {
        if !self.agent.open {
            return None;
        }
        self.check_agent();
        let busy = self.agent.pending.is_some();
        let mut line = self.agent.draft.replace(['\n', '\r'], " ");
        if self.agent.focused {
            let (start, end) = self.edit_caret_range(&line);
            if start != end {
                line.insert(end, '〕');
                line.insert(start, '〔')
            } else {
                line.insert(start, '│')
            }
        }
        if self.agent.draft.is_empty() {
            line.push_str("描述文案、字号或宽高的修改，回车发送")
        }
        let status = if self.agent.status.is_empty() {
            "单选文字图层。仅向本地引擎发送指令、选中文字、ID、字号及尺寸。"
        } else {
            &self.agent.status
        };
        Some(
            div()
                .flex()
                .flex_col()
                .flex_shrink_0()
                .gap(px(5.))
                .px(px(12.))
                .py(px(7.))
                .bg(rgb(TOOLBAR))
                .text_sm()
                .text_color(rgb(0xdddddd))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(8.))
                        .child(div().text_color(rgb(MINT)).child("VOO Local Engine"))
                        .child(
                            div()
                                .flex_1()
                                .min_w(px(0.))
                                .overflow_hidden()
                                .whitespace_nowrap()
                                .px(px(8.))
                                .py(px(4.))
                                .bg(rgb(if self.agent.focused {
                                    SELECTED_ROW
                                } else {
                                    STAGE
                                }))
                                .cursor_text()
                                .on_mouse_down(
                                    MouseButton::Left,
                                    cx.listener(|view, _, _, cx| view.focus_agent(cx)),
                                )
                                .child(line),
                        )
                        .child(toolbar_button(
                            if busy { "取消" } else { "发送" },
                            "提交指令或取消请求",
                            cx.listener(|view, _, _, cx| view.send_agent(cx)),
                        ))
                        .child(toolbar_button(
                            "关闭",
                            "关闭并取消请求",
                            cx.listener(|view, _, _, cx| view.toggle_agent(cx)),
                        )),
                )
                .child(div().text_xs().child(status.to_owned())),
        )
    }
}
