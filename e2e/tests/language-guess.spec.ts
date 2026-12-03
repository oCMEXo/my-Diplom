import { expect, test } from "@playwright/test";
import { createFile, createProject, openAs, register } from "./helpers.js";

const PYTHON = [
  "def total(items):",
  "    result = 0",
  "    for item in items:",
  "        result += item.price",
  "    return result",
  "",
  "print(total([]))",
  "",
].join("\n");

test("a file without an extension gets its language from the model in one click", async ({ browser, request }) => {
  const owner = await register(request, "Anna");
  const project = await createProject(request, owner, "Guessing");
  const file = await createFile(request, owner, project.id, "script");

  const page = await openAs(browser, owner, `/projects/${project.id}/files/${file.id}`);
  await expect(page.getByText("Synced")).toBeVisible();
  await expect(page.getByRole("button", { name: "Unknown language: plain text" })).toBeAttached();

  await page.locator(".monaco-editor").first().click();
  await page.keyboard.insertText(PYTHON);

  const suggestion = page.getByRole("button", { name: /Looks like Python/ });
  await expect(suggestion).toBeVisible();
  await suggestion.click();

  await expect(page.getByRole("button", { name: "Python: highlighting and running" })).toBeAttached();
  await expect(suggestion).toBeHidden();
  await page.context().close();
});
