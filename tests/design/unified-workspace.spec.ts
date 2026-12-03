import type { Locator } from "@playwright/test";
import { ROUTES } from "../../src/constants/routes.constant.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { buildProjectRoute } from "../../src/utilities/route.utility.ts";
import { seedCustomer, seedCustomers, seedStandaloneProject } from "../../src/api/seed-data.ts";

const buttonStyle = (button: Locator) =>
  button.evaluate(element => {
    const css = getComputedStyle(element);
    return {
      height: css.height,
      radius: css.borderRadius,
      background: css.backgroundColor,
      image: css.backgroundImage,
      text: css.color,
    };
  });

test("customer and employee creation share a compact button and preserve hover motion without a fill change", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const appearances = [];
  for (const [path, name] of [
    [ROUTES.CUSTOMERS, "לקוח חדש"],
    [ROUTES.EMPLOYEES, "הוספת עובד"],
  ]) {
    await page.goto(path);
    const button = page.getByRole("button", { name, exact: true });
    await expect(button).toBeVisible();
    const neutral = await buttonStyle(button);
    expect(parseFloat(neutral.height)).toBe(36);
    appearances.push(neutral);
    await button.hover();
    await expect.poll(() => button.evaluate(el => getComputedStyle(el).transform)).not.toBe("none");
    await page.mouse.down();
    try {
      expect(await buttonStyle(button)).toEqual(neutral);
      await expect(button.locator(".MuiTouchRipple-root")).toHaveCount(0);
    } finally {
      await page.mouse.move(0, 0);
      await page.mouse.up();
    }
  }
  expect(appearances[1]).toEqual(appearances[0]);
});

for (const width of [1280, 390]) {
  test(`customers append on scroll, preserve shell and restore a later row on Back at ${width}px`, async ({
    api,
    page,
  }) => {
    await seedCustomers(api, 35);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(ROUTES.CUSTOMERS);
    const header = page.getByRole("heading", { level: 1 });
    const region = page.locator(
      width === 390 ? '[data-app-scroll-region="list"]' : '[data-app-scroll-region="table"]',
    );
    const rows =
      width === 390
        ? region.getByRole("region")
        : region.getByRole("row").filter({ has: page.getByRole("cell") });
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    const initial = await header.boundingBox();
    await region.evaluate(el => el.scrollTo(0, el.scrollHeight));
    await expect.poll(() => rows.count()).toBeGreaterThan(count);
    const row = rows.nth(count);
    await row.scrollIntoViewIfNeeded();
    const scrollTop = await region.evaluate(el => el.scrollTop);
    expect(scrollTop).toBeGreaterThan(0);
    expect(await header.boundingBox()).toEqual(initial);
    const overflow = await page.evaluate(() => [
      document.documentElement.scrollHeight - innerHeight,
      document.documentElement.scrollWidth - innerWidth,
    ]);
    expect(Math.max(...overflow)).toBeLessThanOrEqual(1);
    await row.click();
    await expect(page).toHaveURL(/\/customers?\/[^/]+$/);
    await page.goBack();
    await expect(page).toHaveURL(ROUTES.CUSTOMERS);
    await expect(row).toBeInViewport();
    await expect
      .poll(async () => Math.abs((await region.evaluate(el => el.scrollTop)) - scrollTop))
      .toBeLessThanOrEqual(2);
  });

  test(`project document title and action align with content edges at ${width}px`, async ({
    api,
    page,
  }) => {
    const project = await seedStandaloneProject(api, await seedCustomer(api));
    await page.setViewportSize({ width, height: 800 });
    await page.goto(buildProjectRoute(project.id));
    for (const [name, action] of [
      ["כתבי כמויות", "יצירת כתב כמויות"],
      ["הצעות מחיר", "הצעת מחיר חדשה"],
      ["כתבי רכש", "יצירת כתב רכש"],
    ]) {
      await page.getByRole("tab", { name, exact: true }).click();
      const panel = page.getByRole("tabpanel", { name, exact: true });
      const heading = panel.getByRole("heading", { name, exact: true });
      const button = panel.getByRole("button", { name: action, exact: true });
      const body = panel.getByRole("region", { name, exact: true });
      await expect(button).toBeVisible();
      const [h, b, content] = await Promise.all([
        heading.boundingBox(),
        button.boundingBox(),
        body.boundingBox(),
      ]);
      if (!h || !b || !content) throw new Error("Document panel geometry unavailable");
      expect(Math.abs(h.x + h.width - content.x - content.width)).toBeLessThanOrEqual(2);
      expect(Math.abs(b.x - content.x)).toBeLessThanOrEqual(2);
    }
  });
}
