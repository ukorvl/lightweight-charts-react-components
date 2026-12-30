import { readdirSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { test, expect } from "@playwright/test";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const samplesDir = path.join(__dirname, "../..", "src/samples");
const examplesCount = readdirSync(samplesDir, { withFileTypes: true }).filter(dirent =>
  dirent.isDirectory()
).length;
const unresolvedTemplatePattern = /\$\{[^}]+\}/;

test.describe("Main page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("has title", async ({ page }) => {
    await expect(page).toHaveTitle(
      process.env.VITE_APP_DEFAULT_TITLE || "Wrong title, you should read from env"
    );
  });

  test("has important metatags", async ({ page }) => {
    const metas = ["description", "keywords", "author"];

    for (const meta of metas) {
      const metaTag = page.locator(`meta[name="${meta}"]`);
      await expect(metaTag).toHaveCount(1);
      await expect(metaTag).toHaveAttribute("name", meta);
      await expect(metaTag).toHaveAttribute("content", expect.any(String));
    }
  });

  test("canvas rendering", async ({ page }) => {
    const exampleSection = page.getByLabel("Examples of library usage");
    await expect(exampleSection).toHaveCount(1);

    const examples = exampleSection.locator(">div");
    await expect(examples).toHaveCount(examplesCount);

    const canvases = examples.locator("canvas");
    const canvasesCount = await canvases.count();
    for (let i = 0; i < canvasesCount; i++) await expect(canvases.nth(i)).toBeVisible();
  });

  test("multiple series tooltip names the date and values", async ({ page }) => {
    const sample = page
      .getByLabel("Examples of library usage")
      .locator(">div")
      .filter({ has: page.getByRole("tablist", { name: "tooltips tabs" }) });
    const tab = sample.getByRole("tab", { name: "Multiple series" });
    await tab.click();

    // Stay clear of the tooltip itself on narrow screens.
    await sample.getByRole("tabpanel").hover({ position: { x: 40, y: 40 } });
    const tooltip = sample.getByRole("tooltip");
    const rows = tooltip.getByText(/^Asset [A-D]:/);
    await expect(rows).toHaveCount(4);
    const time = await tooltip.getByText(/^\d{4}-\d{2}-\d{2}$/).innerText();
    const values = (await rows.allTextContents()).join(", ");
    await expect(tooltip).toHaveAccessibleName(
      `Tooltip with chart data for time ${time} is ${values}`
    );

    await tab.hover();
    await expect(tooltip).toHaveCount(0);
  });

  test("valid links", async ({ page }) => {
    const hrefAttrs = await page
      .locator("a")
      .evaluateAll(links => links.map(link => link.getAttribute("href")));

    const urls = hrefAttrs.filter((url): url is string => url !== null);

    for (const url of urls) {
      expect
        .soft(
          unresolvedTemplatePattern.test(url),
          `URL contains unresolved template placeholder: ${url}`
        )
        .toBeFalsy();

      try {
        new URL(url, page.url());
      } catch {
        // eslint-disable-next-line playwright/no-conditional-expect
        expect.soft(false, `Invalid URL: ${url}`).toBeTruthy();
      }
    }
  });
});
