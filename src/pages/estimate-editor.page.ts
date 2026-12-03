import { expect, type Page, type Locator } from "@playwright/test";

export const createEstimateEditorPage = (page: Page) => {
  const table = page.getByRole("table", { name: "פריטים מהקטלוג לפי אזור", exact: true });
  const document = page.getByRole("article", { name: "תצוגה מקדימה של כתב הכמויות" });
  const itemRows = table.getByRole("row").filter({
    has: page.getByRole("combobox", { name: "בחירת פריט מהקטלוג", exact: true }),
  });
  const selectCatalogueItem = async (
    row: Locator,
    sku: string,
    description: string,
  ): Promise<void> => {
    const field = row.getByRole("combobox", { name: "בחירת פריט מהקטלוג", exact: true });
    await field.click();
    const dialog = page.getByRole("dialog", { name: "בחירת פריט מהקטלוג", exact: true });
    await dialog.getByRole("combobox").fill(sku);
    await dialog.getByRole("option", { name: `${sku} · ${description}`, exact: true }).click();
    await expect(dialog).toBeHidden();
  };
  const details = async (row: Locator): Promise<Locator> => {
    const id = await row
      .getByRole("button", { name: "מדידות וכללים" })
      .getAttribute("aria-controls");
    if (!id) {
      throw new Error("Expected a measurement disclosure target");
    }

    return page.locator(`[id="${id}"]`);
  };
  return { table, document, itemRows, details, selectCatalogueItem };
};
