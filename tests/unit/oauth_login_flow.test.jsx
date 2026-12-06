import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { loadLocale } from "../../src/shared/i18n.js";
import { useUserStore } from "../../src/canvas/store/user_store.js";
import ProfileSection from "../../src/canvas/components/settings_profile.jsx";

describe("OAuth login UI and provider matching", () => {
  afterEach(async () => {
    useUserStore.getState().cancelOAuth();
    useUserStore.setState({
      oauthProvidersList: [],
      oauthProvidersState: "idle",
      authBusy: false,
      oauthBusyProvider: null,
      authError: "",
    });
    await loadLocale("en");
  });

  it("enables Google/GitHub buttons in Settings Profile when providers are objects and renders brand icons", async () => {
    await loadLocale("zh");
    useUserStore.setState({
      oauthProvidersList: [
        { id: "google", name: "Google" },
        { id: "github", name: "GitHub" },
      ],
      oauthProvidersState: "ready",
      authBusy: false,
      authError: "oauthFailed", // opens the inline auth form in SSR
    });

    const html = renderToStaticMarkup(<ProfileSection />);
    expect(html).toContain("https://thesvg.org/icons/google/default.svg");
    expect(html).toContain("https://thesvg.org/icons/github/dark.svg");
    // Neither Google nor GitHub button should be disabled when both are returned
    expect(html).not.toMatch(/disabled=""[^>]*>.*通过Google登录/);
    expect(html).not.toMatch(/disabled=""[^>]*>.*通过GitHub登录/);
  });

  it("cancelOAuth resets stuck authBusy state cleanly", () => {
    useUserStore.setState({ authBusy: true, oauthBusyProvider: "google" });
    useUserStore.getState().cancelOAuth();
    expect(useUserStore.getState().authBusy).toBe(false);
    expect(useUserStore.getState().oauthBusyProvider).toBeNull();
  });
});
