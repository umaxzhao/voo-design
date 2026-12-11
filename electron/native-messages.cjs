const messages = {
  en: { title: "Unsaved changes", message: "Close without saving your changes?",
    detail: "Your current unsaved edits will be discarded.", keep: "Keep editing", discard: "Discard and close" },
  zh: { title: "未保存的更改", message: "放弃未保存的更改并关闭？",
    detail: "当前尚未保存的编辑内容将被丢弃。", keep: "继续编辑", discard: "放弃并关闭" },
};
exports.closeMessages = locale => messages[String(locale).startsWith("zh") ? "zh" : "en"];

const saveConflictMessages = {
  en: {
    title: "File changed on disk",
    message: "This file changed since you opened it.",
    detail: "Overwrite the newer version, save your version as a conflicted copy, or cancel.",
    overwrite: "Overwrite",
    copy: "Save as conflicted copy",
    cancel: "Cancel",
  },
  zh: {
    title: "文件已在磁盘上更改",
    message: "此文件在你打开后已被修改。",
    detail: "可以覆盖较新的版本、把你的版本另存为冲突副本，或取消。",
    overwrite: "覆盖",
    copy: "另存为冲突副本",
    cancel: "取消",
  },
};
exports.saveConflictMessages = locale =>
  saveConflictMessages[String(locale).startsWith("zh") ? "zh" : "en"];
