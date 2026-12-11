// Narrow-screen layout and keyboard reachability of the skills settings panel.
import assert from "node:assert/strict";
import fs from "node:fs";
import { EXTERNAL_SKILL_PACKAGES, getDefaultInstalledAgentSkills } from "../../src/shared/agent_skills.js";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const width = Number(process.env.VOO_E2E_WIDTH || 390);
const height = width < 600 ? 844 : 1000;

await withEditorBrowser(
  async ({ page }) => {
    const openSkillsTab = async () => {
      const settings = page.getByRole("button", { name: "Settings" }).first();
      await settings.waitFor({ state: "visible", timeout: 10_000 });
      await settings.click();
      await page.getByText(/^MCP & Skills$|^MCP 与技能$/).first().click();
      const tab = page.getByTestId("mcp-skills-tab-skills");
      await tab.waitFor({ state: "visible", timeout: 10_000 });
      await tab.focus();
      await page.keyboard.press("Enter");
      await page.getByTestId("agent-skills-unified").waitFor({ timeout: 10_000 });
    };

    await openSkillsTab();
    const active = () =>
      page.evaluate(() => document.activeElement?.getAttribute("data-testid") || document.activeElement?.tagName || "NONE");

    const builtinGroup = page.getByTestId("agent-skills-group-builtin");
    assert.match(await builtinGroup.getAttribute("aria-label"), /\(\d+\)/, "the group header reads its count");
    assert.equal(await builtinGroup.getAttribute("aria-expanded"), "true", "the built-in group starts expanded");
    assert.ok(await builtinGroup.getAttribute("aria-controls"), "the group header controls a body");
    assert.equal(await page.getByTestId("agent-skills-group-installed").count(), 0, "empty groups are hidden");
    // The header sticks to the top of the settings scroll area.
    const main = page.locator('main[role="tabpanel"]');
    const mainBox = await main.boundingBox();
    await main.evaluate((element) => {
      element.scrollTop = 600;
    });
    await page.waitForTimeout(100);
    const stickyBox = await builtinGroup.boundingBox();
    assert.ok(
      stickyBox.y >= mainBox.y - 1 && stickyBox.y < mainBox.y + 40,
      `the group header sticks (${stickyBox.y} vs ${mainBox.y})`,
    );
    await main.evaluate((element) => {
      element.scrollTop = 0;
    });

    const countBeforeCollapse = await page.getByTestId("agent-skills-group-count-builtin").textContent();
    await builtinGroup.click();
    assert.equal(await builtinGroup.getAttribute("aria-expanded"), "false", "the header collapses");
    assert.equal(await page.getByTestId("agent-skills-presets").count(), 0, "the collapsed body is not rendered");
    assert.equal(
      await page.getByTestId("agent-skills-group-count-builtin").textContent(),
      countBeforeCollapse,
      "the count is independent of the collapsed state",
    );
    await builtinGroup.click();
    assert.equal(await builtinGroup.getAttribute("aria-expanded"), "true", "the header expands again");
    assert.equal(await page.getByTestId("agent-skills-presets").count(), 1, "the body is back");

    // The preview panel shows the entry metadata next to its content.
    await page.getByTestId("agent-skill-details-preset-frontend-design").click();
    await page.getByTestId("agent-skill-preview").waitFor({ timeout: 5_000 });
    assert.equal(await page.getByTestId("agent-skill-preview").getAttribute("role"), "dialog", "the preview is a dialog");
    assert.equal(await page.getByTestId("agent-skill-preview").getAttribute("aria-modal"), "true");
    assert.equal(await active(), "agent-skill-preview-close", "opening the preview focuses its close button");
    assert.equal(await page.getByTestId("agent-skill-preview-location").count(), 1, "the preview shows the location");
    assert.equal(await page.getByTestId("agent-skill-preview-permissions").count(), 1, "the preview shows the permissions note");
    assert.match(
      await page.getByTestId("agent-skill-preview-version").textContent(),
      /—/,
      "a missing version renders a placeholder",
    );
    const inDialog = () =>
      page.evaluate(() =>
        Boolean(document.querySelector('[data-testid="agent-skill-preview"]')?.contains(document.activeElement)),
      );
    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press("Tab");
      assert.equal(await inDialog(), true, `Tab ${step} stays inside the dialog`);
    }
    await page.keyboard.press("Shift+Tab");
    assert.equal(await inDialog(), true, "Shift+Tab stays inside the dialog");
    await page.keyboard.press("Escape");
    await page.getByTestId("agent-skill-preview").waitFor({ state: "detached", timeout: 5_000 });
    assert.equal(await active(), "agent-skill-details-preset-frontend-design", "closing restores focus to the trigger");

    const packRow = page.getByTestId(`agent-skill-external-${EXTERNAL_SKILL_PACKAGES[0].id}`);
    await page.getByTestId(`agent-skill-install-${EXTERNAL_SKILL_PACKAGES[0].id}`).click();
    const packLink = packRow.locator("a").last();
    await packLink.waitFor({ timeout: 5_000 });
    const packHref = await packLink.getAttribute("href");
    assert.equal(packHref, EXTERNAL_SKILL_PACKAGES[0].sourceUrl, "the pack source link points at the catalog URL");
    assert.equal(await packLink.isVisible(), true, "the pack source link is visible");
    const packBox = await packLink.boundingBox();
    assert.ok(packBox.width >= 44 && packBox.height >= 44, `the pack source link keeps a >=44px hit area (${packBox.width}x${packBox.height})`);
    await packRow.getByRole("button", { name: /Cancel|取消/ }).click();
    const installButton = page.getByTestId(`agent-skill-install-${EXTERNAL_SKILL_PACKAGES[0].id}`);
    await installButton.waitFor({ timeout: 5_000 });
    await installButton.focus();
    await page.keyboard.press("Enter");
    await page.getByTestId(`agent-skill-external-status-${EXTERNAL_SKILL_PACKAGES[0].id}`).waitFor({ timeout: 5_000 });
    await packRow.getByRole("button", { name: /Cancel|取消/ }).click();

    const packIdForFocus = EXTERNAL_SKILL_PACKAGES[0].id;
    const installForFocus = page.getByTestId(`agent-skill-install-${packIdForFocus}`);
    await installForFocus.focus();
    await page.keyboard.press("Enter");
    await page.getByTestId(`agent-skill-external-status-${packIdForFocus}`).waitFor({ timeout: 5_000 });
    assert.equal(await active(), `agent-skill-copy-${packIdForFocus}`, "installing focuses the command actions");
    // A pending request survives a restart.
    await page.reload();
    await page.getByTestId("editor-top-bar").waitFor({ timeout: 30_000 });
    await openSkillsTab();
    await page.getByTestId(`agent-skill-external-status-${packIdForFocus}`).waitFor({ timeout: 5_000 });
    const packRowAfterReload = page.getByTestId(`agent-skill-external-${packIdForFocus}`);
    await packRowAfterReload.getByRole("button", { name: /Cancel|取消/ }).focus();
    await page.keyboard.press("Enter");
    const installAfterReload = page.getByTestId(`agent-skill-install-${packIdForFocus}`);
    await installAfterReload.waitFor({ timeout: 5_000 });
    assert.equal(await active(), `agent-skill-install-${packIdForFocus}`, "cancelling returns focus to install");

    // A storage failure while installing rolls the row back and retry works.
    await page.evaluate(() => {
      window.__originalSetItemForInstall = localStorage.setItem;
      localStorage.setItem = () => {
        throw new DOMException("quota", "QuotaExceededError");
      };
    });
    await page.getByTestId(`agent-skill-install-${packIdForFocus}`).click();
    await page.getByTestId("agent-skills-error").waitFor({ timeout: 5_000 });
    assert.equal(
      await page.getByTestId(`agent-skill-external-status-${packIdForFocus}`).count(),
      0,
      "a failed install rolls back to installable",
    );
    await page.evaluate(() => {
      localStorage.setItem = window.__originalSetItemForInstall;
    });
    await page.getByTestId("agent-skills-retry").click();
    await page.getByTestId(`agent-skill-external-status-${packIdForFocus}`).waitFor({ timeout: 5_000 });
    await page.getByTestId(`agent-skill-external-${packIdForFocus}`).getByRole("button", { name: /Cancel|取消/ }).click();

    // A storage failure while refreshing a pack rolls the version back.
    const packId = EXTERNAL_SKILL_PACKAGES[0].id;
    await page.evaluate(
      ([packId, defaults]) => {
        const packName = document.querySelector(`[data-testid="agent-skill-external-${packId}"] span`)?.textContent?.trim();
        const storedSkills = localStorage.getItem("agent.skills");
        const skills = storedSkills ? JSON.parse(storedSkills) : [...defaults];
        if (!skills.some((skill) => skill.id === packId)) {
          skills.push({ id: packId, name: packName || "Appllama Skills", description: "", content: "pack body", enabled: true });
        }
        localStorage.setItem("agent.skills", JSON.stringify(skills));
        localStorage.setItem(
          "agent.externalSkillPacks",
          JSON.stringify({ [packId]: { status: "installable", requestedAt: null, version: "1.0.0" } }),
        );
      },
      [packId, getDefaultInstalledAgentSkills()],
    );
    await page.reload();
    await page.getByTestId("editor-top-bar").waitFor({ timeout: 30_000 });
    await openSkillsTab();
    const versionLine = page.getByTestId(`agent-skill-external-version-${packId}`);
    assert.match(await versionLine.textContent(), /v1\.0\.0/, "the outdated version is shown");
    await page.evaluate(() => {
      window.__originalSetItem = localStorage.setItem;
      localStorage.setItem = () => {
        throw new DOMException("quota", "QuotaExceededError");
      };
    });
    await page.getByTestId(`agent-skill-external-refresh-${packId}`).click();
    await page.getByTestId("agent-skills-error").waitFor({ timeout: 5_000 });
    assert.match(await page.getByTestId("agent-skills-error").textContent(), /storage|存储/i);
    assert.match(await versionLine.textContent(), /v1\.0\.0/, "the failed refresh keeps the old version");
    await page.evaluate(() => {
      localStorage.setItem = window.__originalSetItem;
    });
    await page.getByTestId("agent-skills-retry").click();
    await page.waitForTimeout(300);
    assert.equal(await page.getByTestId("agent-skills-error").count(), 0, "the retry clears the error");
    assert.match(await versionLine.textContent(), /up to date|已是最新/, "the retry applies the update");
    await page.evaluate((packId) => {
      const skills = JSON.parse(localStorage.getItem("agent.skills") || "[]").filter((skill) => skill.id !== packId);
      localStorage.setItem("agent.skills", JSON.stringify(skills));
    }, packId);
    await page.reload();
    await page.getByTestId("editor-top-bar").waitFor({ timeout: 30_000 });
    await openSkillsTab();

    const report = await page.evaluate(() => {
      const box = (el) => {
        const rect = el.getBoundingClientRect();
        return { w: Math.round(rect.width), h: Math.round(rect.height) };
      };
      const label = (el) =>
        el.getAttribute("data-testid") ||
        el.getAttribute("aria-label") ||
        (el.textContent || "").trim().slice(0, 24) ||
        el.tagName;
      const panel = document.querySelector('[data-testid="agent-skills-unified"]');
      const controls = [...panel.querySelectorAll("button, input, [role=switch], a")].map((el) => ({
        label: label(el),
        tag: el.tagName,
        box: box(el),
      }));
      return { viewport: { w: innerWidth, h: innerHeight }, overflowX: document.documentElement.scrollWidth > innerWidth, controls };
    });

    const tabOrder = [];
    const focusStyles = [];
    await page.getByTestId("agent-skills-search").focus();
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press("Tab");
      const stop = await page.evaluate(() => {
        const el = document.activeElement;
        const style = getComputedStyle(el);
        return {
          label: el?.getAttribute("data-testid") || el?.getAttribute("aria-label") || el?.tagName || "NONE",
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          outlineColor: style.outlineColor,
          boxShadow: style.boxShadow,
        };
      });
      tabOrder.push(stop.label);
      focusStyles.push(stop);
    }

    const under44 = report.controls.filter((control) => control.box.w < 44 || control.box.h < 44);
    console.log(
      JSON.stringify(
        { viewport: report.viewport, overflowX: report.overflowX, controls: report.controls.length, under44, tabOrder, focusStyles },
        null,
        2,
      ),
    );

    assert.equal(report.overflowX, false, "the skills panel must not scroll horizontally at 390px");
    if (width < 600) {
      assert.deepEqual(under44, [], "every skills control must keep a >=44px hit area on narrow screens");
    }
    assert.equal(new Set(tabOrder).size, tabOrder.length, "Tab must not revisit the same control");
    assert.equal(tabOrder[0], "agent-skills-groups-toggle-all", "the first Tab stop is the collapse-all button");
    assert.equal(tabOrder[1], "agent-skills-group-builtin", "then the built-in group header");
    // The first group's move-up is disabled, so Tab goes straight to move-down.
    assert.equal(tabOrder[2], "agent-skills-move-down-builtin", "then the move-down button");
    assert.match(tabOrder[3], /^agent-skill-preset-link-preset-/, "then the preset source link");
    assert.match(tabOrder[4], /^agent-skill-details-preset-/, "then the details button");
    assert.match(tabOrder[5], /^agent-skill-preset-toggle-preset-/, "then the preset toggle");
    for (const stop of focusStyles) {
      const outlineVisible =
        stop.outlineWidth !== "0px" && stop.outlineStyle !== "none" && !/rgba\(0, 0, 0, 0\)|transparent/.test(stop.outlineColor);
      assert.equal(
        stop.boxShadow !== "none" || outlineVisible,
        true,
        `${stop.label} must show a focus indicator (outline ${stop.outlineWidth} ${stop.outlineColor}, shadow ${stop.boxShadow})`,
      );
    }
    // Add one custom skill so the row's switch and two-step remove can be
    // driven from the keyboard at the same narrow width.
    await page.getByTestId("agent-skills-form-toggle").click();
    const form = page.getByRole("button", { name: /Save Skill|保存 Skill/ }).locator("xpath=ancestor::form");
    await form.locator("input").nth(0).fill("Narrow Skill");
    const longDescription = "A deliberately long skill description that wraps across several lines in the narrow preview panel and is clamped to two lines. ".slice(0, 150);
    await form.locator("input").nth(1).fill(longDescription);
    await form.locator("textarea").fill("# Narrow\nkeyboard flow");
    await form.locator('button[type="submit"]').click();
    await page.getByTestId("agent-skills-list").waitFor({ timeout: 10_000 });
    const rowTestid = await page
      .getByTestId("agent-skills-list")
      .locator('[data-testid^="agent-skill-item-"]')
      .first()
      .getAttribute("data-testid");
    const id = String(rowTestid).replace("agent-skill-item-", "");
    assert.equal(await page.getByTestId("agent-skills-group-installed").count(), 1, "the installed group appears once it has entries");
    const row = page.getByTestId(`agent-skill-item-${id}`);

    await page.getByTestId("agent-skills-list").focus();
    await page.keyboard.press("End");
    assert.match(await active(), /^agent-skill-(details|remove|edit|export)-/, "End reaches the last row");
    await page.keyboard.press("Home");
    assert.match(await active(), /^agent-skill-(details|remove|edit|export)-/, "Home reaches the first row");
    await page.keyboard.press("PageDown");

    await page.getByTestId(`agent-skill-details-${id}`).click();
    const description = page.getByTestId("agent-skill-preview-description");
    await description.waitFor({ timeout: 5_000 });
    assert.equal(
      await description.getAttribute("title"),
      longDescription.trim().slice(0, 160),
      "the stored description stays available on hover",
    );
    if (width < 600) {
      const clamp = await description.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight }));
      assert.ok(clamp.scroll > clamp.client, `the description is clamped (${clamp.client}/${clamp.scroll})`);
    }
    await page.keyboard.press("Escape");
    await page.getByTestId("agent-skill-preview").waitFor({ state: "detached", timeout: 5_000 });

    // Only the row's controls are interactive; the row body is not a button.
    assert.equal(await row.getAttribute("tabindex"), null, "the row is not in the tab order");
    await row.click({ position: { x: 8, y: 8 } });
    assert.equal(await page.getByTestId("agent-skill-preview").count(), 0, "clicking the row body does nothing");
    const rowControls = await row.locator("button, a, input, [tabindex]").evaluateAll((els) => els.map((el) => el.tagName));
    assert.ok(rowControls.every((tag) => tag === "BUTTON"), `row controls are buttons: ${rowControls.join(",")}`);

    // Each group header is keyboard operable.
    for (const group of ["installed", "external"]) {
      const header = page.getByTestId(`agent-skills-group-${group}`);
      await header.focus();
      const before = await header.getAttribute("aria-expanded");
      await page.keyboard.press("Enter");
      assert.notEqual(await header.getAttribute("aria-expanded"), before, `Enter toggles ${group}`);
      await page.keyboard.press("Enter");
      assert.equal(await header.getAttribute("aria-expanded"), before, `Enter restores ${group}`);
    }


    const badge = page.getByTestId("agent-skill-source-installed").first();
    const badgeBox = await badge.boundingBox();
    assert.ok(badgeBox.width > 0 && badgeBox.height > 0, "the source badge is visible");
    assert.equal(
      await badge.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      true,
      "the source badge text is not truncated",
    );

    // Move buttons expose their target and disable at the edges.
    assert.equal(await page.getByTestId("agent-skills-move-up-builtin").isDisabled(), true, "the first group cannot move up");
    assert.equal(await page.getByTestId("agent-skills-move-down-external").isDisabled(), true, "the last group cannot move down");
    assert.match(await page.getByTestId("agent-skills-move-down-builtin").getAttribute("aria-label"), /Built-in/);

    const rowLabel = await row.getAttribute("aria-label");
    assert.match(rowLabel, /Narrow Skill/);
    assert.match(rowLabel, /Installed/);
    assert.match(rowLabel, /Enabled/);
    const switchControl = row.locator('[role="switch"]');
    const switchBox = await switchControl.boundingBox();
    const removeControl = page.getByTestId(`agent-skill-remove-${id}`);
    const removeBox = await removeControl.boundingBox();
    const checkedBefore = await switchControl.getAttribute("aria-checked");
    await switchControl.focus();
    await page.keyboard.press("Space");
    const checkedAfter = await switchControl.getAttribute("aria-checked");
    assert.match(await row.getAttribute("aria-label"), /Disabled/, "the row label follows the switch");

    await removeControl.focus();
    await page.keyboard.press("Enter");
    const confirmGroup = page
      .getByTestId(`agent-skill-item-${id}`)
      .locator('[role="group"]')
      .filter({ has: page.getByTestId(`agent-skill-remove-confirm-${id}`) });
    assert.match(await confirmGroup.getAttribute("aria-label"), /Remove|移除/, "the confirmation is named");
    const afterEnter = { confirm: await page.getByTestId(`agent-skill-remove-confirm-${id}`).count(), active: await active() };
    await page.keyboard.press("Escape");
    const afterEscape = { confirm: await page.getByTestId(`agent-skill-remove-confirm-${id}`).count(), active: await active() };
    assert.match(await page.getByTestId("agent-skills-announcer").textContent(), /cancelled|已取消/, "cancelling is announced");
    // The confirmation expires on its own and gives focus back.
    await removeControl.focus();
    await page.keyboard.press("Enter");
    await page.getByTestId(`agent-skill-remove-confirm-${id}`).waitFor({ timeout: 5_000 });
    await page.waitForTimeout(4_300);
    assert.equal(await page.getByTestId(`agent-skill-remove-confirm-${id}`).count(), 0, "the confirmation expires");
    assert.equal(await active(), `agent-skill-remove-${id}`, "expiring returns focus to remove");
    assert.equal(await page.getByTestId(`agent-skill-item-${id}`).count(), 1, "cancelling keeps the row");

    console.log(JSON.stringify({ row: { switchBox, removeBox, checkedBefore, checkedAfter, afterEnter, afterEscape } }, null, 2));
    if (width < 600) {
      assert.ok(switchBox.width >= 44 && switchBox.height >= 44, "the row switch keeps a >=44px hit area");
      assert.ok(removeBox.width >= 44 && removeBox.height >= 44, "the remove button keeps a >=44px hit area");
    }
    assert.notEqual(checkedBefore, checkedAfter, "Space toggles the row switch");
    assert.equal(afterEnter.confirm, 1, "Enter opens the remove confirmation");
    assert.equal(afterEnter.active, `agent-skill-remove-confirm-${id}`, "focus moves into the confirmation");
    assert.equal(afterEscape.confirm, 0, "Escape cancels the remove confirmation");
    assert.equal(afterEscape.active, `agent-skill-remove-${id}`, "Escape returns focus to the remove button");
    // Group headers are keyboard operable: Enter toggles, Home/End jump.
    const builtinHeader = page.getByTestId("agent-skills-group-builtin");
    await builtinHeader.focus();
    await page.keyboard.press("End");
    assert.equal(await active(), "agent-skills-group-external", "End moves to the last group header");
    await page.keyboard.press("Home");
    assert.equal(await active(), "agent-skills-group-builtin", "Home moves to the first group header");
    const expandedBefore = await builtinHeader.getAttribute("aria-expanded");
    await page.keyboard.press("Enter");
    assert.notEqual(await builtinHeader.getAttribute("aria-expanded"), expandedBefore, "Enter toggles the group");
    if ((await builtinHeader.getAttribute("aria-expanded")) === "false") await builtinHeader.click();
    const beforeSpace = await builtinHeader.getAttribute("aria-expanded");
    await builtinHeader.focus();
    await page.keyboard.press("Space");
    assert.notEqual(await builtinHeader.getAttribute("aria-expanded"), beforeSpace, "Space toggles the group");
    if ((await builtinHeader.getAttribute("aria-expanded")) === "false") await builtinHeader.click();

    // Collapse is remembered, and a search expands matching groups.
    const presetCount = await page
      .getByTestId("agent-skills-presets")
      .locator('[data-testid^="agent-skill-preset-preset-"]')
      .count();
    assert.equal(
      Number(await page.getByTestId("agent-skills-group-count-builtin").textContent()),
      presetCount,
      "the group badge matches the preset count",
    );
    await page.getByTestId("agent-skills-group-builtin").click();
    assert.equal(await page.getByTestId("agent-skills-group-builtin").getAttribute("aria-expanded"), "false");
    await page.reload();
    await page.getByTestId("editor-top-bar").waitFor({ timeout: 30_000 });
    await openSkillsTab();
    assert.equal(
      await page.getByTestId("agent-skills-group-builtin").getAttribute("aria-expanded"),
      "false",
      "the collapsed state survives a reload",
    );
    await page.getByTestId("agent-skills-search").fill("frontend");
    assert.equal(
      await page.getByTestId("agent-skills-group-builtin").getAttribute("aria-expanded"),
      "true",
      "a search expands matching groups",
    );
    const matching = await page
      .getByTestId("agent-skills-presets")
      .locator('[data-testid^="agent-skill-preset-preset-"]')
      .count();
    assert.equal(
      Number(await page.getByTestId("agent-skills-group-count-builtin").textContent()),
      matching,
      "the badge shows the match count while searching",
    );
    assert.ok(
      (await page.getByTestId("agent-skills-result-count").textContent()).startsWith(`${matching} `),
      "the result count follows the search",
    );
    assert.ok(
      (await page.getByTestId("agent-skills-presets").locator("mark").count()) > 0,
      "matching text is highlighted",
    );
    await page.getByTestId("agent-skills-search-clear").click();
    assert.equal(await page.getByTestId("agent-skills-search").inputValue(), "", "the clear button empties the search");
    assert.equal(await page.getByTestId("agent-skills-search-clear").count(), 0, "the clear button hides when empty");
    await page.getByTestId("agent-skills-search").fill("zzz-no-such-skill");
    await page.getByTestId("agent-skills-empty").waitFor({ timeout: 5_000 });
    await page.waitForFunction(
      () => /No matching|没有匹配/.test(document.querySelector('[data-testid="agent-skills-announcer"]')?.textContent ?? ""),
      null,
      { timeout: 5_000 },
    );
    assert.equal(await page.getByTestId("agent-skills-clear-filters").count(), 1, "an empty search suggests clearing it");
    assert.equal(await page.getByTestId("agent-skills-show-all").count(), 1, "an empty search suggests all sources");
    await page.getByTestId("agent-skills-clear-filters").focus();
    await page.keyboard.press("Escape");
    assert.equal(await page.getByTestId("agent-skills-search").inputValue(), "", "Escape clears the search from the empty state");
    assert.equal(await active(), "agent-skills-search", "Escape returns focus to the search field");
    assert.equal(await page.getByTestId("agent-skills-empty").count(), 0, "clearing the filter restores the list");
    await page.getByTestId("agent-skills-search").fill("zzz-no-such-skill");
    await page.getByTestId("agent-skills-empty").waitFor({ timeout: 5_000 });
    await page.getByTestId("agent-skills-clear-filters").click();
    assert.equal(await page.getByTestId("agent-skills-empty").count(), 0, "the clear button also restores the list");

    // Clearing the query restores the list and keeps the collapsed state.
    if ((await page.getByTestId("agent-skills-group-builtin").getAttribute("aria-expanded")) === "true") {
      await page.getByTestId("agent-skills-group-builtin").click();
    }
    assert.equal(await page.getByTestId("agent-skills-group-builtin").getAttribute("aria-expanded"), "false");
    await page.getByTestId("agent-skills-search").fill("zzz-no-such-skill");
    await page.getByTestId("agent-skills-empty").waitFor({ timeout: 5_000 });
    await page.getByTestId("agent-skills-search").focus();
    await page.keyboard.press("Escape");
    assert.equal(await page.getByTestId("agent-skills-search").count(), 1, "Escape does not close the panel");
    assert.equal(await page.getByTestId("agent-skills-group-builtin").getAttribute("aria-expanded"), "false", "the collapsed state is kept");
    await page.getByTestId("agent-skills-group-builtin").click();
    assert.equal(await page.getByTestId("agent-skills-group-builtin").getAttribute("aria-expanded"), "true");
    await page.getByTestId("agent-skills-group-builtin").click();
    await page.getByTestId("agent-skills-search").fill("zzz-no-such-skill");
    await page.getByTestId("agent-skills-empty").waitFor({ timeout: 5_000 });
    await page.getByTestId("agent-skills-show-all").focus();
    await page.keyboard.press("Enter");
    assert.equal(
      await page.getByTestId("agent-skills-group-builtin").getAttribute("aria-expanded"),
      "true",
      "showing all sources expands the groups",
    );
    assert.equal(await active(), "agent-skills-search", "showing all sources returns focus to the search field");

    await page.getByTestId("agent-skills-search").fill("");
    await page.getByTestId("agent-skills-groups-toggle-all").click();
    for (const group of ["builtin", "installed", "external"]) {
      assert.equal(
        await page.getByTestId(`agent-skills-group-${group}`).getAttribute("aria-expanded"),
        "false",
        `collapse all collapses ${group}`,
      );
    }
    await page.getByTestId("agent-skills-groups-toggle-all").click();
    for (const group of ["builtin", "installed", "external"]) {
      assert.equal(
        await page.getByTestId(`agent-skills-group-${group}`).getAttribute("aria-expanded"),
        "true",
        `expand all expands ${group}`,
      );
    }
    // Edit a custom skill, then its validation error path.
    assert.match(await page.getByTestId(`agent-skill-edit-${id}`).getAttribute("aria-label"), /Renamed Skill|Narrow Skill/);
    assert.match(await page.getByTestId(`agent-skill-export-${id}`).getAttribute("aria-label"), /Renamed Skill|Narrow Skill/);
    await page.getByTestId(`agent-skill-edit-${id}`).focus();
    await page.keyboard.press("Enter");
    const editForm = page.getByRole("button", { name: /Save Skill|保存 Skill/ }).locator("xpath=ancestor::form");
    assert.equal(await active(), "agent-skill-name-input", "editing focuses the name field");
    const nameInput = editForm.locator("input").first();
    assert.equal(await nameInput.inputValue(), "Narrow Skill", "the edit form is prefilled");
    // Enter confirms an IME candidate; it must not submit the form mid-composition.
    await nameInput.evaluate((input) => {
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setValue.call(input, "   ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.keyboard.press("Enter");
    assert.equal(await page.getByTestId("agent-skills-error").count(), 0, "Enter during composition does not submit");
    await nameInput.evaluate((input) => {
      const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setValue.call(input, "Renamed Skill");
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "Renamed Skill" }));
    });
    await nameInput.fill("Renamed Skill");
    await editForm.locator('button[type="submit"]').click();
    await page.waitForTimeout(200);
    assert.equal(await page.getByTestId(`agent-skill-item-${id}`).count(), 1, "editing keeps the id");
    assert.match(await page.getByTestId(`agent-skill-item-${id}`).textContent(), /Renamed Skill/);
    await page.getByTestId(`agent-skill-edit-${id}`).click();
    await nameInput.fill("   ");
    await editForm.locator('button[type="submit"]').click();
    await page.getByTestId("agent-skills-error").waitFor({ timeout: 5_000 });
    assert.match(await page.getByTestId(`agent-skill-item-${id}`).textContent(), /Renamed Skill/, "an invalid edit keeps the old name");
    await nameInput.fill("x".repeat(61));
    await editForm.locator('button[type="submit"]').click();
    await page.getByTestId("agent-skills-error").waitFor({ timeout: 5_000 });
    assert.match(await page.getByTestId("agent-skills-error").textContent(), /60/);
    assert.match(await page.getByTestId(`agent-skill-item-${id}`).textContent(), /Renamed Skill/, "an over-long name keeps the old name");
    await page.getByTestId("agent-skills-form-toggle").click();

    // Export writes a SKILL.md; importing it back updates the same entry.
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId(`agent-skill-export-${id}`).click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), "renamed-skill.md", "the exported file name is sanitised");
    await page.getByTestId("agent-skills-export-notice").waitFor({ timeout: 5_000 });
    // Notices are transient by design and are never persisted.
    await page.waitForTimeout(2_300);
    assert.equal(await page.getByTestId("agent-skills-export-notice").count(), 0, "the export notice expires");
    const persistedKeys = await page.evaluate(() => Object.keys(localStorage));
    assert.equal(
      persistedKeys.some((key) => /notice|upgraded|warning/i.test(key)),
      false,
      `no notice is persisted (${persistedKeys.join(",")})`,
    );
    const exported = fs.readFileSync(await download.path(), "utf8");
    assert.match(exported, /^---\nname: Renamed Skill\n/);
    assert.match(exported, /# Narrow/);
    const fileInput = page.locator('input[type="file"][accept=".md,.markdown,.txt"]');
    const rowCount = () => page.getByTestId("agent-skills-list").locator('[data-testid^="agent-skill-item-"]').count();
    const countBeforeImport = await rowCount();

    // A new import lands in the list and is highlighted.
    await fileInput.setInputFiles({
      name: "fresh.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("---\nname: Fresh Import\n---\n\nfresh body"),
    });
    const freshRow = page
      .getByTestId("agent-skills-list")
      .locator('[data-testid^="agent-skill-item-"]')
      .filter({ hasText: "Fresh Import" });
    await freshRow.waitFor({ timeout: 5_000 });
    assert.equal(await freshRow.getAttribute("data-highlighted"), "true", "the imported row is highlighted");
    assert.equal(await rowCount(), countBeforeImport + 1);

    // A duplicate import asks first: skip keeps it, overwrite updates it.
    const countWithFresh = await rowCount();
    await fileInput.setInputFiles({ name: "renamed.md", mimeType: "text/markdown", buffer: Buffer.from(exported) });
    await page.getByTestId("agent-skills-import-duplicate").waitFor({ timeout: 5_000 });
    await page.getByTestId("agent-skills-import-skip").click();
    assert.equal(await page.getByTestId("agent-skills-import-duplicate").count(), 0);
    assert.equal(await rowCount(), countWithFresh, "skipping keeps the list");

    await fileInput.setInputFiles({ name: "renamed.md", mimeType: "text/markdown", buffer: Buffer.from(exported) });
    await page.getByTestId("agent-skills-import-duplicate").waitFor({ timeout: 5_000 });
    await page.getByTestId("agent-skills-import-overwrite").click();
    await page.getByTestId("agent-skills-notice").waitFor({ timeout: 5_000 });
    assert.equal(await rowCount(), countWithFresh, "overwriting keeps one entry");

    // An import reveals the installed group even when it was collapsed.
    await page.getByTestId("agent-skills-group-installed").click();
    assert.equal(await page.getByTestId("agent-skills-group-installed").getAttribute("aria-expanded"), "false");
    await fileInput.setInputFiles({
      name: "revealed.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("---\nname: Revealed Skill\n---\n\nrevealed body"),
    });
    const revealedRow = page.getByTestId("agent-skills-list").locator('[data-testid^="agent-skill-item-revealed"]');
    await revealedRow.waitFor({ timeout: 5_000 });
    assert.equal(
      await page.getByTestId("agent-skills-group-installed").getAttribute("aria-expanded"),
      "true",
      "importing expands the installed group",
    );

    // An invalid SKILL.md shows an import error and adds nothing.
    const countBeforeInvalid = await page
      .getByTestId("agent-skills-list")
      .locator('[data-testid^="agent-skill-item-"]')
      .count();
    await page.locator('input[type="file"][accept=".md,.markdown,.txt"]').setInputFiles({
      name: "broken.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("---\nname: Broken\n---"),
    });
    await page.getByTestId("agent-skills-error").waitFor({ timeout: 5_000 });
    assert.match(await page.getByTestId("agent-skills-error").textContent(), /SKILL\.md/);
    assert.equal(
      await page.getByTestId("agent-skills-list").locator('[data-testid^="agent-skill-item-"]').count(),
      countBeforeInvalid,
      "an invalid import adds nothing",
    );

    // A toggle survives a restart; a failed write rolls the UI back and retries.
    const rowSwitch = page.locator(`[data-testid="agent-skill-item-${id}"] [role="switch"]`);
    const checkedBeforeReload = await rowSwitch.getAttribute("aria-checked");
    await rowSwitch.click();
    const checkedAfterClick = await rowSwitch.getAttribute("aria-checked");
    assert.notEqual(checkedAfterClick, checkedBeforeReload, "the row switch toggles");
    await page.reload();
    await page.getByTestId("editor-top-bar").waitFor({ timeout: 30_000 });
    await openSkillsTab();
    const reopenedSwitch = page.locator(`[data-testid="agent-skill-item-${id}"] [role="switch"]`);
    assert.equal(
      await reopenedSwitch.getAttribute("aria-checked"),
      checkedAfterClick,
      "the toggle survives a reload",
    );

    await page.evaluate(() => {
      window.__originalSetItem = localStorage.setItem;
      localStorage.setItem = () => {
        throw new DOMException("quota", "QuotaExceededError");
      };
    });
    const beforeFailure = await reopenedSwitch.getAttribute("aria-checked");
    await reopenedSwitch.click();
    await page.getByTestId("agent-skills-error").waitFor({ timeout: 5_000 });
    assert.equal(
      await reopenedSwitch.getAttribute("aria-checked"),
      beforeFailure,
      "a failed write rolls the UI back",
    );
    await page.evaluate(() => {
      localStorage.setItem = window.__originalSetItem;
    });
    await page.getByTestId("agent-skills-retry").click();
    await page.getByTestId("agent-skills-error").waitFor({ state: "detached", timeout: 5_000 });
    assert.notEqual(
      await reopenedSwitch.getAttribute("aria-checked"),
      beforeFailure,
      "retry applies the write",
    );

    // Two toggles in the same task must both land in storage.
    await page.getByTestId("agent-skills-search").fill("");
    const toggleA = "agent-skill-preset-toggle-preset-frontend-design";
    const toggleB = "agent-skill-preset-toggle-preset-emil-design-eng";
    await page.evaluate(([a, b]) => {
      document.querySelector(`[data-testid="${a}"]`).click();
      document.querySelector(`[data-testid="${b}"]`).click();
    }, [toggleA, toggleB]);
    await page.waitForTimeout(150);
    await page.reload();
    await page.getByTestId("editor-top-bar").waitFor({ timeout: 30_000 });
    await openSkillsTab();
    assert.equal(await page.getByTestId(toggleA).getAttribute("aria-pressed"), "false", "the first rapid toggle persisted");
    assert.equal(await page.getByTestId(toggleB).getAttribute("aria-pressed"), "false", "the second rapid toggle persisted");

    // The remove confirmation can be completed with the keyboard alone.
    await page.getByTestId(`agent-skill-remove-${id}`).focus();
    await page.keyboard.press("Enter");
    await page.getByTestId(`agent-skill-remove-confirm-${id}`).focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    assert.equal(await page.getByTestId(`agent-skill-item-${id}`).count(), 0, "keyboard removes the skill");
    assert.match(await active(), /agent-skills-list|agent-skill-/, "focus stays in the list after removal");
    assert.match(await page.getByTestId("agent-skills-announcer").textContent(), /removed|已移除/, "removal is announced");

    // Cmd/Ctrl+F focuses the search field from anywhere in the panel.
    await page.getByTestId("agent-skills-group-builtin").focus();
    await page.keyboard.press("Control+f");
    assert.equal(await active(), "agent-skills-search", "Cmd/Ctrl+F focuses the search field");
    const labelledSearch = page.getByLabel(/Search skills|搜索 Skill/).first();
    assert.equal(await labelledSearch.getAttribute("data-testid"), "agent-skills-search", "the search field has an accessible name");

    // IME composition must not filter until the text is committed.
    const ensureExpanded = async (group) => {
      const header = page.getByTestId(`agent-skills-group-${group}`);
      if ((await header.getAttribute("aria-expanded")) === "false") await header.click();
    };
    await ensureExpanded("builtin");
    await ensureExpanded("installed");
    const search = page.getByTestId("agent-skills-search");
    const presetCards = () =>
      page.getByTestId("agent-skills-presets").locator('[data-testid^="agent-skill-preset-preset-"]').count();
    const cardsBeforeIme = await presetCards();
    await search.evaluate((input) => {
      const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      setValue.call(input, "haibao");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    assert.equal(await presetCards(), cardsBeforeIme, "composition text does not filter");
    await search.evaluate((input) => {
      const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setValue.call(input, "海报");
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "海报" }));
    });
    assert.notEqual(await presetCards(), cardsBeforeIme, "the committed text filters");
    assert.equal(await search.inputValue(), "海报", "the committed text stays in the field");
    const imeCount = await presetCards();
    await search.fill("海报");
    assert.equal(await presetCards(), imeCount, "commit and direct typing agree");
    await search.fill("");

    // The group order is persisted.
    const headerOrder = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('button[data-testid^="agent-skills-group-"]')].map((el) =>
          el.getAttribute("data-testid").replace("agent-skills-group-", ""),
        ),
      );
    for (let step = 0; step < 2; step += 1) {
      const moveUp = page.getByTestId("agent-skills-move-up-external");
      if (await moveUp.isEnabled()) await moveUp.click();
    }
    await page.waitForTimeout(150);
    assert.deepEqual(await headerOrder(), ["external", "builtin", "installed"], "moving up reorders the visible groups");
    await page.reload();
    await page.getByTestId("editor-top-bar").waitFor({ timeout: 30_000 });
    await openSkillsTab();
    assert.deepEqual(await headerOrder(), ["external", "builtin", "installed"], "the group order survives a reload");
    await page.getByTestId("agent-skills-search").fill("frontend");
    assert.deepEqual(await headerOrder(), ["builtin"], "filtering hides groups without matches");
    await page.getByTestId("agent-skills-search").fill("");
    assert.deepEqual(await headerOrder(), ["external", "builtin", "installed"], "the custom order returns after clearing");
    assert.equal(await page.getByTestId("agent-skills-groups-reset-order").count(), 1, "a non-default order offers a reset");
    await page.getByTestId("agent-skills-groups-reset-order").click();
    await page.waitForTimeout(150);
    assert.deepEqual(await headerOrder(), ["builtin", "installed", "external"], "reset restores the catalog order");
    assert.equal(await page.getByTestId("agent-skills-groups-reset-order").count(), 0, "the reset hides at the default");
    await page.waitForFunction(
      () => /reset|恢复默认/.test(document.querySelector('[data-testid="agent-skills-announcer"]')?.textContent ?? ""),
      null,
      { timeout: 5_000 },
    );


    // Recent searches are offered again after clearing the field.
    await page.getByTestId("agent-skills-search").fill("poster");
    await page.waitForTimeout(800);
    await page.getByTestId("agent-skills-search-clear").click();
    const recentChip = page.getByTestId("agent-skill-recent-0");
    await recentChip.waitFor({ timeout: 5_000 });
    assert.equal(await recentChip.textContent(), "poster", "the settled search is remembered");
    await recentChip.click();
    assert.equal(await page.getByTestId("agent-skills-search").inputValue(), "poster", "a recent chip restores the query");
    await page.getByTestId("agent-skills-search-clear").click();
    // A search that matched nothing is not worth remembering.
    await page.getByTestId("agent-skills-search").fill("zzz-no-such-skill");
    await page.waitForTimeout(800);
    await page.getByTestId("agent-skills-search-clear").click();
    assert.equal(
      await page.getByTestId("agent-skills-recent").getByText("zzz-no-such-skill").count(),
      0,
      "an empty search is not remembered",
    );
    await page.getByTestId("agent-skills-clear-history").click();
    assert.equal(await page.getByTestId("agent-skills-recent").count(), 0, "clearing history hides the chips");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("agent.skillSearchHistory")),
      "[]",
      "cleared history is persisted as an empty list",
    );

    console.log(`skills panel e2e passed at ${width}px`);
  },
  { mcpLink: false, openDocument: false, viewport: { width, height } },
);
