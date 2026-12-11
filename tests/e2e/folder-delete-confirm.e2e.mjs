// Folder deletion uses the in-app ConfirmDialog: Escape cancels, confirm deletes.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: /New folder|新建文件夹/ }).first().click();
  await page.waitForTimeout(300);
  await page.keyboard.type("e2e-folder");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  const folder = () => page.getByText("e2e-folder", { exact: true }).first();
  if (!(await folder().count())) throw new Error("Folder was not created");

  const openDelete = async () => {
    await folder().click({ button: "right" });
    await page.waitForTimeout(300);
    await page.getByRole("menuitem", { name: /Delete project|删除项目/ }).first().click();
    await page.waitForTimeout(300);
  };

  await openDelete();
  const dialog = page.getByTestId("delete-folder-dialog");
  if (!(await dialog.isVisible())) throw new Error("Delete folder dialog did not open");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  if (await dialog.count()) throw new Error("Escape did not close the dialog");
  if (!(await folder().count())) throw new Error("Escape deleted the folder");

  await openDelete();
  await page.getByTestId("delete-folder-dialog-confirm").click();
  await page.waitForTimeout(500);
  if (await dialog.count()) throw new Error("Confirm did not close the dialog");
  if (await folder().count()) throw new Error("Confirm did not delete the folder");
  console.log("folder delete confirm e2e passed");
}, { mcpLink: false, openDocument: false });
