import { randomUUID } from "node:crypto";
import { ROUTES } from "../../src/constants/routes.constant.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { QUOTATION } from "../../src/constants/quotation.constant.ts";
import { createCatalogueFixture } from "../../src/environment/quotation-fixtures.ts";

for (const width of [1280, 390]) {
  test(`catalogue filters combine before pagination and keep the list inside the viewport at ${width}px`, async ({
    page,
    api,
  }) => {
    const prefix = randomUUID().slice(0, 8);
    const brand = `QA-${prefix}`;
    const item = {
      brand,
      equipmentRole: QUOTATION.ROLE.INDOOR,
      systemType: QUOTATION.SYSTEM.VRF,
      description: `מאייד ${prefix}`,
      price: "100",
    };
    const expected = [];
    for (let i = 0; i < 22; i++) expected.push(await createCatalogueFixture(item));
    const unpriced = await createCatalogueFixture({ ...item, price: "0" });
    const excluded = [
      await createCatalogueFixture({
        ...item,
        description: `מעבה ${prefix}`,
        equipmentRole: QUOTATION.ROLE.OUTDOOR,
      }),
      await createCatalogueFixture({ ...item, brand: QUOTATION.OTHER_BRAND }),
      await createCatalogueFixture({ ...item, systemType: QUOTATION.SYSTEM.MULTI }),
    ];
    const query = new URLSearchParams({
      search: prefix,
      category: "מאיידים",
      system: "VRF",
      brand,
      pricedOnly: "true",
      batchSize: "20",
    });
    const fetchPage = async () => {
      const response = await api.send("GET", `/catalogue-item/directory?${query}`);
      expect(response.ok()).toBe(true);
      return (await response.json()) as { items: { id: string }[]; nextCursor: string | null };
    };
    const first = await fetchPage();
    expect(first.items).toHaveLength(20);
    expect(first.nextCursor).toBeTruthy();
    query.set("batchCursor", first.nextCursor!);
    const second = await fetchPage();
    expect(second.nextCursor).toBeNull();
    expect([...first.items, ...second.items].map(entry => entry.id).sort()).toEqual(
      expected.map(entry => entry.id).sort(),
    );
    await page.setViewportSize({ width, height: 800 });
    if (width === 1280) {
      await page.goto(ROUTES.BOARD);
      await page
        .getByRole("navigation")
        .getByRole("button", { name: "כרטיס פריט", exact: true })
        .click();
    } else await page.goto("/catalogue");
    await expect(page.getByRole("heading", { level: 1, name: "כרטיס פריט" })).toBeVisible();
    await page.getByRole("searchbox").fill(prefix);
    const priced = page.getByRole("checkbox", { name: "רק עם מחיר" });
    await expect(priced).toBeChecked();
    for (const [label, value] of [
      ["כל הקטגוריות", "מאיידים"],
      ["כל החברות", brand],
      ["כל סוגי המערכות", "VRF"],
    ]) {
      const selector = page.getByRole("combobox", { name: label });
      await selector.click();
      await page.getByRole("listbox").getByRole("option", { name: value, exact: true }).click();
      const bounds = await selector.boundingBox();
      expect(bounds?.width).toBeLessThanOrEqual(width === 390 ? 360 : 220);
    }
    const rows = page.locator("[data-row-id]");
    const scroller = page.locator(
      width === 390 ? '[data-app-scroll-region="list"]' : '[data-app-scroll-region="table"]',
    );
    await expect
      .poll(async () => {
        await scroller.evaluate(el => el.scrollTo(0, el.scrollHeight));
        return rows.count();
      })
      .toBe(22);
    for (const entry of [...excluded, unpriced])
      await expect(page.locator(`[data-row-id="${entry.id}"]`)).toHaveCount(0);
    await priced.uncheck();
    await expect
      .poll(async () => {
        await scroller.evaluate(el => el.scrollTo(0, el.scrollHeight));
        return rows.count();
      })
      .toBe(23);
    await expect(page.locator(`[data-row-id="${unpriced.id}"]`)).toHaveCount(1);
    expect(
      await page.evaluate(() =>
        Math.max(
          document.documentElement.scrollWidth - innerWidth,
          document.documentElement.scrollHeight - innerHeight,
        ),
      ),
    ).toBeLessThanOrEqual(1);
  });
}
