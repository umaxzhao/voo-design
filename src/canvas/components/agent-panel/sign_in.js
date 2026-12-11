import { useUserStore } from "../../store/user_store.js";

/**
 * The one sign-in action every guest hint ends in.
 *
 * Opening the Settings tab alone is not enough: the sign-in form is collapsed
 * behind a second button there, so a visitor who just read "sign in to
 * continue" would have to find the same action again. Remember the intent in
 * the store first; the profile section consumes it and opens the form.
 */
export function openSignIn(mode = "login") {
  useUserStore.getState().openAuthModal(mode);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("voo:open-settings", { detail: { tab: "general" } }),
    );
  }
}
