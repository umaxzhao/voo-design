import { useEffect, useState } from "react";
import ConfirmDialog from "./welcome_dashboard/confirm_dialog.jsx";
import { setConfirmActionHandler } from "./confirm_action_service.js";
import { useI18n } from "../use_i18n.js";

/** Mounts one app-wide confirmation dialog for confirmAction(). */
export default function ConfirmActionHost() {
  const { t } = useI18n();
  const [request, setRequest] = useState(null);

  useEffect(() => setConfirmActionHandler((options) => new Promise((resolve) => {
    setRequest({
      options: typeof options === "string" ? { body: options } : options ?? {},
      resolve,
    });
  })), []);

  const settle = (value) => {
    setRequest((current) => {
      current?.resolve(value);
      return null;
    });
  };

  return (
    <ConfirmDialog
      open={Boolean(request)}
      title={request?.options?.title ?? t("welcome.dialog.confirm")}
      body={request?.options?.body ?? ""}
      confirmLabel={request?.options?.confirmLabel ?? t("welcome.dialog.confirm")}
      cancelLabel={request?.options?.cancelLabel ?? t("welcome.dialog.cancel")}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
      testId={request?.options?.testId ?? "confirm-action"}
    />
  );
}
