import { ROUTES } from "../../src/constants/routes.constant.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { URLS } from "../../src/constants/environment.constant.ts";
import { USER_ROLES } from "../../src/constants/user-role.constant.ts";
import { TEST_USERS } from "../../src/constants/test-users.constant.ts";
import { PERMISSIONS } from "../../src/constants/permission.constant.ts";
import { withRolePermissions } from "../../src/environment/role-permissions.ts";

for (const width of [1280, 390]) {
  test(`the CFM calculator sizes ducts and grilles and preserves inputs at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(ROUTES.BOARD);
    const entrySurface = width === 1280 ? page.getByRole("navigation") : page.getByRole("main");
    await entrySurface.getByRole("button", { name: "מחשבון CFM", exact: true }).click();
    await expect(page).toHaveURL(ROUTES.AIRFLOW);
    await expect(page.getByRole("heading", { name: "מחשבון CFM", exact: true })).toBeVisible();
    const data = page.getByRole("region", { name: "נתוני ספיקה", exact: true });
    const results = page.getByRole("region", { name: "תוצאות ספיקה", exact: true });
    const widths = page.getByRole("region", { name: "גובה לפי רוחבים נפוצים", exact: true });
    const flow = data.getByLabel("ספיקה (CFM)", { exact: true });
    const speed = data.getByLabel("מהירות רצויה (FPM)", { exact: true });
    const ductWidth = data.getByLabel("רוחב (ס״מ)", { exact: true });
    const height = data.getByLabel("גובה (ס״מ)", { exact: true });
    const insulation = data.getByLabel("תוספת בידוד (ס״מ)", { exact: true });
    const type = data.getByRole("combobox", { name: "סוג חישוב", exact: true });

    await expect(flow).toHaveValue("1480");
    await expect(speed).toHaveValue("700");
    await expect(insulation).toHaveValue("5");
    await expect(results.getByText("20 × 136 ס״מ", { exact: true })).toBeVisible();
    await expect(results.getByText("מהירות בפועל", { exact: true })).toHaveCount(0);
    await data.getByRole("combobox", { name: "מהירויות נפוצות", exact: true }).click();
    await page.getByRole("option", { name: "מהירות מותאמת", exact: true }).click();
    await expect(speed).toHaveValue("");
    await expect(results.getByText("הזינו ספיקה ומהירות חיוביות ומידות תקינות.")).toBeVisible();
    await speed.fill("700");
    await widths.getByRole("button", { name: "בחירת רוחב 30 ס״מ", exact: true }).click();
    await expect(ductWidth).toHaveValue("30");
    await height.fill("60");
    await expect(results.getByText("761.3 FPM", { exact: true })).toBeVisible();
    await type.click();
    await page.getByRole("option", { name: "תריס DCL", exact: true }).click();
    await expect(insulation).toHaveCount(0);
    await expect(results.getByText("1,065.8 FPM", { exact: true })).toBeVisible();

    await page.reload();
    await expect(type).toContainText("תריס DCL");
    await expect(ductWidth).toHaveValue("30");
    await expect(height).toHaveValue("60");
    await expect(insulation).toHaveCount(0);
    await expect(results.getByText("1,065.8 FPM", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({ path: info.outputPath(`airflow-calculator-${width}.png`) });
  });
}

test("mobile estimate readers without the board can open the CFM calculator", async ({
  openPageAs,
}) => {
  await withRolePermissions(
    USER_ROLES.SECRETARY,
    [PERMISSIONS.ENGINEERING_ESTIMATES_READ, PERMISSIONS.CUSTOMERS_READ],
    async () => {
      const page = await openPageAs(TEST_USERS[USER_ROLES.SECRETARY]);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(new URL(ROUTES.CUSTOMERS, URLS.FRONTEND).href);
      const navigation = page.getByRole("navigation");
      await expect(navigation.getByRole("button", { name: "תיקים", exact: true })).toHaveCount(0);
      await navigation.getByRole("button", { name: "מחשבון CFM", exact: true }).click();
      await expect(page).toHaveURL(new URL(ROUTES.AIRFLOW, URLS.FRONTEND).href);
      await expect(page.getByRole("heading", { name: "מחשבון CFM", exact: true })).toBeVisible();
    },
  );
});
