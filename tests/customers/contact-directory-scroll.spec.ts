import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { createUniqueName } from "../../src/utilities/test-data.utility.ts";

test("contacts paginate inside the table and stop scrolling at the last contact", async ({
  api,
  page,
}) => {
  const prefix = createUniqueName("גלילת אנשי קשר");
  const count = 51;
  for (let index = 1; index <= count; index++) {
    const response = await api.send("POST", "/contact-directory", {
      name: `${prefix} ${index}`,
      phone: "+12025550123",
    });
    expect(response.ok()).toBe(true);
  }

  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto("/contacts");
  const search = page.getByRole("searchbox", { name: "חיפוש אנשי קשר" });
  const firstPage = page.waitForResponse(response => {
    const url = new URL(response.url());
    return (
      url.pathname.endsWith("/contact-directory/page") &&
      url.searchParams.get("search") === prefix &&
      !url.searchParams.has("cursor")
    );
  });
  await search.fill(prefix);
  await firstPage;
  const table = page.locator('[data-app-scroll-region="table"]');
  const rows = table.getByRole("row").filter({ hasText: prefix });
  await expect(rows).toHaveCount(count - 1);
  const header = table.getByRole("columnheader", { name: "שם", exact: true });
  await table.evaluate(element => element.scrollTo(0, element.scrollHeight));
  await expect(rows).toHaveCount(count);
  await table.evaluate(element => element.scrollTo(0, element.scrollHeight));
  await expect(header).toBeInViewport();
  await expect(rows.last()).toBeInViewport({ ratio: 1 });
  const gap = await rows.last().evaluate(row => {
    const viewport = row.closest('[data-app-scroll-region="table"]')!;
    return viewport.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom;
  });
  expect(gap).toBeLessThanOrEqual(8);

  await search.fill(`${prefix} 51`);
  await expect(rows).toHaveCount(1);
  expect(
    await table.evaluate(element => element.scrollHeight - element.clientHeight),
  ).toBeLessThanOrEqual(1);
});
