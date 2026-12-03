import {
  seedBuilding,
  seedCustomer,
  seedApartment,
  seedStandaloneProject,
} from "../../src/api/seed-data.ts";

import {
  buildProjectRoute,
  buildApartmentRoute,
  buildQuotationRoute,
} from "../../src/utilities/route.utility.ts";

import { createQuotation } from "../../src/api/quotation.api.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { mockDriveManagement } from "../../src/mocks/drive-management.mock.ts";
import { openWorkspaceTab, workspaceTab } from "../../src/pages/project-workspace.component.ts";

for (const width of [1280, 390]) {
  test(`the project overview exposes ordered stages and scoped work at ${width}px`, async ({
    api,
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const customer = await seedCustomer(api);
    const project =
      width === 1280
        ? await seedStandaloneProject(api, customer)
        : await seedBuilding(api, customer);
    const recordCustomer = width === 1280 ? customer : await seedCustomer(api);
    const record = width === 1280 ? project : await seedApartment(api, project, recordCustomer);
    const workspace =
      width === 1280 ? buildProjectRoute(record.id) : buildApartmentRoute(project.id, record.id);
    const quotation = await createQuotation(api, recordCustomer.id, record.id);
    const unrelated = await createQuotation(
      api,
      customer.id,
      project.id === record.id ? (await seedStandaloneProject(api, customer)).id : project.id,
    );
    await mockDriveManagement(page, record.id);
    await page.goto(workspace);

    await expect(workspaceTab(page, "overview")).toHaveAttribute("aria-selected", "true");
    await expect(workspaceTab(page, "overview")).toBeInViewport({ ratio: 1 });
    const stages = page.getByRole("list", { name: "שלבי הפרויקט", exact: true });
    await expect(stages).toBeInViewport({ ratio: 1 });
    await expect(stages.getByRole("listitem")).toHaveText([
      "הצעה",
      /הזמנה$/,
      /תוכנית$/,
      /אישורים$/,
    ]);
    await expect(stages.locator('[aria-current="step"]')).toHaveText("הצעה");
    for (const name of ["תיק טיפול", "תוכניות הנדסה"]) {
      await expect(page.getByRole("tab", { name, exact: true })).toHaveCount(0);
    }
    const overview = page.getByRole("tabpanel", { name: "סקירה", exact: true });
    await expect(
      overview.getByRole("heading", { name: "מה יש בפרויקט", exact: true }),
    ).toBeVisible();
    await expect(overview.getByRole("heading", { name: "פרטים", exact: true })).toBeVisible();
    await expect(overview.getByRole("heading", { name: "אנשי קשר", exact: true })).toBeVisible();
    if (width === 1280) {
      for (const heading of ["סוג", "פריט", "סטטוס"]) {
        await expect(
          overview.getByRole("columnheader", { name: heading, exact: true }),
        ).toBeVisible();
      }
    }
    const quotationRow = overview.getByRole("button", {
      name: `הצעת מחיר · ${quotation.number}`,
      exact: true,
    });
    await expect(quotationRow).toBeVisible();
    await expect(overview.getByText(unrelated.number, { exact: true })).toHaveCount(0);
    const workCard = await overview
      .getByRole("region", { name: "מה יש בפרויקט", exact: true })
      .boundingBox();
    const detailsCard = await overview
      .getByRole("region", { name: "פרטים", exact: true })
      .boundingBox();
    if (!workCard || !detailsCard) throw new Error("Overview cards were not rendered");
    if (width === 1280) expect(detailsCard.x).toBeLessThan(workCard.x);
    else expect(detailsCard.y).toBeGreaterThan(workCard.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({ path: info.outputPath(`project-overview-${width}.png`) });
    await overview
      .getByRole("heading", { name: "מה יש בפרויקט", exact: true })
      .evaluate(el => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: info.outputPath(`project-overview-content-${width}.png`) });

    await quotationRow.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(buildQuotationRoute(quotation.id));
    await page.goBack();
    await overview.getByRole("button", { name: "הגשת תוכנית", exact: true }).click();
    await expect(page).toHaveURL(`${workspace}?tab=files&fileView=review`);
    await page.goBack();
    await openWorkspaceTab(page, "files");
    const files = page.getByRole("tabpanel", { name: "קבצים", exact: true });
    await expect(files).toBeVisible();
    await expect(files.getByRole("tablist")).toHaveCount(0);
    await expect(files.getByRole("button", { name: "בדיקת תוכנית", exact: true })).toHaveCount(0);
    await files.getByRole("button", { name: "אישור תוכניות", exact: true }).click();
    await expect(page).toHaveURL(`${workspace}?tab=files&fileView=review`);
    const dialog = page.getByRole("dialog", { name: "אישור תוכניות", exact: true });
    await expect(
      dialog.getByRole("region", { name: "תוכניות הנדסיות", exact: true }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "סיום", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(`${workspace}?tab=files`);
    await expect(overview).toBeHidden();
  });
}
