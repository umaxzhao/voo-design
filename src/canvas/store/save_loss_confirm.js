import { confirmAction } from "../components/confirm_action_service.js";

/** Ask before a save that would drop content; false keeps the document as is. */
export async function confirmSaveLosses(losses, { confirm = confirmAction, translate = (key) => key } = {}) {
  const lines = (losses ?? []).map((loss) => `• ${translate(loss.key, loss.params)}`).join("\n");
  return confirm({
    title: translate("save.loss.confirm"),
    body: `${translate("save.loss.intro")}\n${lines}\n\n${translate("save.loss.confirm")}`,
    testId: "confirm-save-loss",
  });
}
