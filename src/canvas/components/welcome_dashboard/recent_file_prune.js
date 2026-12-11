/** Drop a recent entry whose workspace file and draft are both gone. */
import { removeRecentFile } from "../../store/recent_files.js";
import { DRAFT_MISSING_KEY } from "./open_recent.js";

export function pruneMissingRecent(
  item,
  result,
  {
    remove = removeRecentFile,
    notify = () => window.dispatchEvent(new CustomEvent("voo:workspace-changed")),
  } = {},
) {
  if (result?.key !== DRAFT_MISSING_KEY) return false;
  remove(item?.id ?? item?.path);
  notify();
  return true;
}
