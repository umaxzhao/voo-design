import { confirmAction } from "../components/confirm_action_service.js";

/** Ask before a paid generation; reject with the tool's cancel code. */
export async function confirmMediaGeneration({
  title,
  body,
  testId,
  confirm = confirmAction,
  cancelledCode = "cancelled",
}) {
  const approved = await confirm({ title, body, testId });
  if (!approved) throw Object.assign(new Error(cancelledCode), { code: cancelledCode });
  return true;
}

/** Ask before a paid image generation. */
export async function confirmImageGeneration({ prompt, confirm = confirmAction, cancelledCode = "cancelled" }) {
  return confirmMediaGeneration({
    title: "Generate image",
    body: `Generate image: "${prompt}"?`,
    testId: "confirm-generate-image",
    confirm,
    cancelledCode,
  });
}

/** Ask before a paid video generation. */
export async function confirmVideoGeneration({ prompt, confirm = confirmAction, cancelledCode = "cancelled" }) {
  return confirmMediaGeneration({
    title: "Generate video",
    body: `Generate video: "${prompt}"?`,
    testId: "confirm-generate-video",
    confirm,
    cancelledCode,
  });
}
