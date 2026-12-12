//! Single-selection subset of canvas_tools.js. The service never supplies authority.
use super::{Document, History, Node};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::oneshot;

mod engine;
mod panel;
#[cfg(test)]
mod tests;

const STALE: &str = "文档、页面或选区已变化，已取消。请重新发送。";
const INVALID: &str = "模型未返回完整、可验证的文字或尺寸操作。请重试。";
const LIMIT: usize = 2048;

#[derive(Default)]
pub(super) struct Agent {
    pub(super) open: bool,
    pub(super) focused: bool,
    pub(super) draft: String,
    status: String,
    pending: Option<Turn>,
    serial: u64,
}

struct Turn {
    // History::new, edits and undo/redo all allocate process-unique revisions.
    revision: u64,
    page: Option<String>,
    id: String,
    _cancel_on_drop: oneshot::Sender<()>,
}

impl Turn {
    fn current(&self, doc: &Document, selected: &[String]) -> bool {
        doc.revision() == self.revision
            && selected == [self.id.as_str()]
            && doc.active_page_id() == self.page
    }
}

fn target<'a>(doc: &'a Document, selected: &[String]) -> Result<(usize, &'a Node), String> {
    let [id] = selected else {
        return Err("请单选一个文字图层。".into());
    };
    let mut matches = doc.nodes.iter().enumerate().filter(|(_, n)| &n.id == id);
    let (index, node) = matches.next().ok_or(STALE)?;
    if matches.next().is_some() || id.is_empty() || id.len() > 256 || node.kind != "text" {
        return Err("需要唯一的文字图层。".into());
    }
    if doc.is_locked(node) || node.lock_position() {
        return Err("图层或位置已锁定。".into());
    }
    if node
        .extra
        .get("textRuns")
        .is_some_and(|runs| !runs.is_null() && !runs.as_array().is_some_and(Vec::is_empty))
    {
        return Err("暂不支持混合样式文字。".into());
    }
    Ok((index, node))
}

impl Agent {
    fn cancel(&mut self, message: &str) {
        if self.pending.take().is_some() {
            self.status = message.into()
        }
    }

    fn begin(
        &mut self,
        doc: &Document,
        selected: &[String],
    ) -> Result<(u64, Value, oneshot::Receiver<()>), String> {
        if self.pending.is_some() {
            return Err("请等待或先取消。".into());
        }
        let instruction = self.draft.trim();
        if instruction.is_empty() || instruction.len() > LIMIT {
            return Err("请输入指令，最多 2048 字节。".into());
        }
        let (_, node) = target(doc, selected)?;
        let text = node
            .extra
            .get("text")
            .and_then(Value::as_str)
            .ok_or("无法读取文字。")?;
        if text.len() > LIMIT {
            return Err("选中文字超过 2048 字节。".into());
        }
        let context = json!({"instruction":instruction,"selection":{
            "layerId":node.id,"text":text,"fontSize":node.extra.get("fontSize").and_then(Value::as_f64),
            "width":node.width,"height":node.height
        }});
        if context.to_string().len() > 12000 {
            return Err("选区上下文过长。".into());
        }
        let (sender, receiver) = oneshot::channel();
        self.serial += 1;
        self.pending = Some(Turn {
            revision: doc.revision(),
            page: doc.active_page_id(),
            id: node.id.clone(),
            _cancel_on_drop: sender,
        });
        self.status = "正在请求 VOO Local Engine…".into();
        Ok((self.serial, context, receiver))
    }

    fn finish(
        &mut self,
        serial: u64,
        history: &mut History,
        selected: &[String],
        result: Result<Vec<Call>, String>,
    ) {
        if self.serial != serial {
            return;
        }
        let Some(turn) = self.pending.take() else {
            return;
        };
        if !turn.current(history.document(), selected) {
            self.status = STALE.into();
            return;
        }
        self.status = match result.and_then(|calls| apply(history, selected, calls)) {
            Ok(summary) => {
                self.draft.clear();
                summary
            }
            Err(reason) => reason,
        };
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Call {
    name: String,
    arguments: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Arguments {
    layer_id: String,
    patch: Patch,
}

// Explicit null is not an omitted field.
fn present<'de, T: Deserialize<'de>, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase", default)]
struct Patch {
    #[serde(deserialize_with = "present")]
    text: Option<String>,
    #[serde(deserialize_with = "present")]
    font_size: Option<f32>,
    #[serde(deserialize_with = "present")]
    width: Option<f32>,
    #[serde(deserialize_with = "present")]
    height: Option<f32>,
}

fn apply(history: &mut History, selected: &[String], calls: Vec<Call>) -> Result<String, String> {
    let doc = history.document();
    let (index, original) = target(doc, selected)?;
    if !(1..=2).contains(&calls.len()) {
        return Err(INVALID.into());
    }
    let mut expected = original.clone();
    let (mut typography, mut geometry) = (false, false);
    for call in calls {
        let Arguments { layer_id, patch: p } =
            serde_json::from_str(&call.arguments).map_err(|_| INVALID)?;
        if layer_id != original.id {
            return Err("模型请求了选区外图层，整批已拒绝。".into());
        }
        let text = p.text.is_some() || p.font_size.is_some();
        let layout = p.width.is_some() || p.height.is_some();
        match call.name.as_str() {
            "mutate_layer_text" if text && !layout && !typography => typography = true,
            "mutate_layer_layout" if layout && !text && !geometry => geometry = true,
            _ => return Err(INVALID.into()),
        }
        if let Some(value) = p.text {
            if value.trim().is_empty()
                || value.len() > LIMIT
                || value.chars().any(|c| c.is_control() && c != '\n')
            {
                return Err("返回的文案为空、过长或有控制字符。".into());
            }
            expected.extra.insert("text".into(), value.into());
        }
        if let Some(size) = p.font_size {
            if !(1.0..=512.0).contains(&size) {
                return Err("字号超出 1–512。".into());
            }
            expected.extra.insert("fontSize".into(), size.into());
        }
        for (value, field) in [
            (p.width, &mut expected.width),
            (p.height, &mut expected.height),
        ] {
            if let Some(value) = value {
                if !(1.0..=16384.0).contains(&value) {
                    return Err("尺寸超出 1–16384。".into());
                }
                *field = value;
            }
        }
    }
    // Preserve point text, but keep fixed-box wrapping aligned with the new width.
    if expected.width != original.width
        && original
            .extra
            .get("boxWidth")
            .and_then(Value::as_f64)
            .is_some_and(|w| w > 0.)
    {
        expected
            .extra
            .insert("boxWidth".into(), expected.width.into());
    }
    if &expected == original {
        return Err("模型未产生变更。".into());
    }
    let mut candidate = doc.clone();
    candidate.nodes[index] = expected.clone();
    history.commit_verified(candidate, |before, after| {
        if after.nodes.len() != before.nodes.len()
            || after.nodes.iter().enumerate().any(|(i, n)| {
                n != if i == index {
                    &expected
                } else {
                    &before.nodes[i]
                }
            })
        {
            return Err("自动布局改变了目标或其他图层，整批已拒绝。".into());
        }
        Ok(())
    })?;
    let actual = &history.document().nodes[index];
    let title: String = actual.extra["text"]
        .as_str()
        .unwrap_or_default()
        .replace(['\n', '\r'], " ")
        .chars()
        .take(24)
        .collect();
    Ok(format!(
        "已核对「{title}」 {} × {}，字号 {}，可撤销或继续发送。",
        actual.width,
        actual.height,
        actual
            .extra
            .get("fontSize")
            .and_then(Value::as_f64)
            .map(|size| size.to_string())
            .unwrap_or_else(|| "默认".into())
    ))
}
