import { confirmAction } from "../components/confirm_action_service.js";

/** Ask before a paid image generation; reject with the tool's cancel code. */
export async function confirmImageGeneration({ prompt, confirm = confirmAction, cancelledCode = "cancelled" }) {
  const approved = await confirm({
    title: "Generate image",
    body: `Generate image: "${prompt}"?`,
    testId: "confirm-generate-image",
  });
  if (!approved) throw Object.assign(new Error(cancelledCode), { code: cancelledCode });
  return true;
}
