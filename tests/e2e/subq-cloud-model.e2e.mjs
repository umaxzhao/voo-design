import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const subqLabel = "SubQ Savant Latest (Official API)";
let catalogRequests = 0;

await withEditorBrowser(
  async ({ page }) => {
    await page.evaluate(async () => {
      const { useUserStore } = await import("/src/canvas/store/user_store.js");
      const { AUTH_TOKEN_STORAGE_KEY } = await import("/src/shared/auth_storage_keys.js");
      localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "isolated-fixture-token");
      useUserStore.setState({ user: { isLoggedIn: true } });
      const { mountAgentCatalogPanel } = await import("/tests/e2e/agent-model-catalog-harness.jsx");
      mountAgentCatalogPanel();
    });

    const trigger = page.getByTestId("agent-composer-model-pill");
    await trigger.click();
    const menu = page.locator("#agent-model-menu");
    await menu.getByText("Test Model", { exact: true }).waitFor();
    await menu.getByText(subqLabel, { exact: true }).click();
    assert.equal(await trigger.innerText(), subqLabel);
    assert.ok(catalogRequests > 0);
    console.log("SubQ Official API and OpenCode Test Model are distinct in the signed-in Agent picker");
  },
  {
    openDocument: false,
    mcpLink: false,
    preparePage: async (page) => {
      await page.route("**/v1/ai/models", (route) => {
        catalogRequests++;
        return route.fulfill({
          json: {
            items: [{
              id: "subq-savant-latest",
              label: subqLabel,
              kind: "text",
              upstream: "subq",
              releaseDate: new Date().toISOString().slice(0, 10),
              priceUnit: "1k_input_tokens",
              priceCredits: { input: 0.0864, output: 0.432 },
            }],
          },
        });
      });
    },
  },
);
