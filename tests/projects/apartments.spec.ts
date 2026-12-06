import {
  openWorkspaceTab,
  projectDetailsDialog,
} from "../../src/pages/project-workspace.component.ts";

import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { SEED_VALUES } from "../../src/constants/seed.constant.ts";
import { createProjectPage } from "../../src/pages/project.page.ts";
import { findCardByTitle } from "../../src/pages/card.component.ts";
import { findFieldByTitle } from "../../src/pages/field.component.ts";
import { USER_ROLES } from "../../src/constants/user-role.constant.ts";
import { buildApartmentRoute } from "../../src/utilities/route.utility.ts";
import { getAuthStatePath } from "../../src/utilities/auth-state.utility.ts";
import { PROJECT_STATUS_NAMES } from "../../src/constants/domain.constant.ts";
import { formatApartmentName } from "../../src/utilities/apartment.utility.ts";
import { readTabCount, expectTabSelected } from "../../src/pages/tab.component.ts";
import { seedBuilding, seedCustomer, seedApartment } from "../../src/api/seed-data.ts";
import { APARTMENT_COPY, PROJECT_PAGE_COPY } from "../../src/constants/copy.constant.ts";
import { createApartmentNumber } from "../../src/utilities/apartment-fixture.utility.ts";
import { createApartmentPage, createApartmentFormPage } from "../../src/pages/apartment.page.ts";

const NEW_APARTMENT = {
  floor: "4",
} as const;

const APARTMENT_NOTE = "הדייר זמין רק בבוקר";

const SINGLE_APARTMENT_COUNT = 1;

test("add an apartment to a building and see it listed and counted", async ({ page, api }) => {
  const building = await seedBuilding(api, await seedCustomer(api));
  const projectPage = createProjectPage(page);
  const formPage = createApartmentFormPage(page);

  await projectPage.goto(building.id);
  await openWorkspaceTab(page, "apartments");
  await projectPage.addApartmentButton.click();
  const customer = await seedCustomer(api);
  const number = createApartmentNumber();
  await formPage.fill({ ...NEW_APARTMENT, number, customerName: customer.name });
  await formPage.submitButton.click();

  await expect(page).toHaveURL(new RegExp(`/projects/${building.id}\\?tab=apartments$`));

  await expect(projectPage.findApartmentRow(formatApartmentName(number))).toBeVisible();
  await expect
    .poll(() => readTabCount(projectPage.statusTab(PROJECT_STATUS_NAMES.NOT_STARTED)))
    .toBe(SINGLE_APARTMENT_COUNT);
});

test("edit an apartment's floor and number, with validation and persistence", async ({
  page,
  api,
}) => {
  const customer = await seedCustomer(api);
  const building = await seedBuilding(api, customer);
  const originalNumber = createApartmentNumber();
  const siblingNumber = createApartmentNumber();
  const originalFloor = "3";
  const apartment = await api.createApartment(building.id, {
    customerId: customer.id,
    customerApartment: originalNumber,
    customerFloor: Number(originalFloor),
  });
  await api.createApartment(building.id, {
    customerId: customer.id,
    customerFloor: 4,
    customerApartment: siblingNumber,
  });
  const number = createApartmentNumber();
  const floor = "-1";
  const trigger = page.getByRole("button", { name: "עריכת דירה", exact: true });
  const editor = page.getByRole("dialog", { name: "עריכת דירה", exact: true });
  const floorField = findFieldByTitle(editor, APARTMENT_COPY.FLOOR);
  const numberField = findFieldByTitle(editor, APARTMENT_COPY.NUMBER);
  const save = editor.getByRole("button", { name: "שמור שינויים", exact: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await createApartmentPage(page).goto(building.id, apartment.id);
  await trigger.click();
  await expect(floorField).toBeFocused();
  await expect(floorField).toHaveValue(originalFloor);
  await expect(numberField).toHaveValue(originalNumber);

  await floorField.fill(floor);
  await editor.getByRole("button", { name: "ביטול", exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(floorField).toHaveValue(originalFloor);
  await numberField.fill("");
  await save.click();
  await expect(editor.getByText("שדה חובה", { exact: true })).toBeVisible();

  await floorField.fill(floor);
  await numberField.fill(siblingNumber);
  await save.click();
  await expect(editor.getByRole("alert")).toContainText("כבר קיימת בבניין");
  await expect(floorField).toHaveValue(floor);

  await numberField.fill(number);
  await save.click();
  await expect(editor).toBeHidden();
  const updatedUnit = `${formatApartmentName(number)} · קומה ${floor}`;
  const heading = page.getByRole("heading", { name: updatedUnit });
  await expect(heading).toBeVisible();
  await page.reload();
  await expect(heading).toBeVisible();
  await expect(page.getByText(apartment.code, { exact: true })).toBeVisible();

  await page.getByRole("link", { name: /חזרה לבניין$/ }).click();
  await expect(page.getByRole("button", { name: updatedUnit, exact: true })).toBeVisible();
});

test.describe("apartment read-only access", () => {
  test.use({ storageState: getAuthStatePath(USER_ROLES.ENGINEER) });

  test("hide apartment editing from users without project update permission", async ({
    page,
    api,
  }) => {
    const building = await seedBuilding(api, await seedCustomer(api));
    const apartment = await seedApartment(api, building);

    await createApartmentPage(page).goto(building.id, apartment.id);

    await expect(page.getByText(apartment.code, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "עריכת דירה", exact: true })).toHaveCount(0);
  });
});

test("an apartment page shows its team and the values inherited from the building", async ({
  page,
  api,
}) => {
  const building = await seedBuilding(api, await seedCustomer(api));
  const apartment = await seedApartment(api, building);
  const apartmentPage = createApartmentPage(page);

  await apartmentPage.goto(building.id, apartment.id);

  await expect(page.getByText(apartment.code)).toBeVisible();
  await openWorkspaceTab(page, "people");
  await expect(findCardByTitle(page, PROJECT_PAGE_COPY.TEAM_TITLE)).toBeVisible();
  await expect(page.getByText(SEED_VALUES.CUSTOMER_CONTACT_NAME, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /חזרה לבניין$/ })).toBeVisible();
});

test("change an apartment stage independently of its building", async ({ page, api }) => {
  const building = await seedBuilding(api, await seedCustomer(api));
  const apartment = await seedApartment(api, building);
  const apartmentPage = createApartmentPage(page);
  const projectPage = createProjectPage(page);

  await apartmentPage.goto(building.id, apartment.id);
  await apartmentPage.stageTab(PROJECT_STATUS_NAMES.IN_PROGRESS).click();

  await expectTabSelected(apartmentPage.stageTab(PROJECT_STATUS_NAMES.IN_PROGRESS));

  await projectPage.goto(building.id);
  await openWorkspaceTab(page, "apartments");

  await expect
    .poll(() => readTabCount(projectPage.statusTab(PROJECT_STATUS_NAMES.IN_PROGRESS)))
    .toBe(SINGLE_APARTMENT_COUNT);
  await expect(projectPage.stagePicker).toHaveValue(PROJECT_STATUS_NAMES.NOT_STARTED);
});

test("save notes on an apartment", async ({ page, api }) => {
  const building = await seedBuilding(api, await seedCustomer(api));
  const apartment = await seedApartment(api, building);
  const apartmentPage = createApartmentPage(page);

  await apartmentPage.goto(building.id, apartment.id);
  await openWorkspaceTab(page, "details");
  await apartmentPage.notesInput.fill(APARTMENT_NOTE);
  await projectDetailsDialog(page).getByRole("button", { name: "סיום", exact: true }).click();
  await openWorkspaceTab(page, "files");
  await openWorkspaceTab(page, "details");
  await expect(apartmentPage.notesInput).toHaveValue(APARTMENT_NOTE);
  await apartmentPage.saveNotesButton.click();

  await expect(apartmentPage.saveNotesButton).toBeDisabled();

  await page.reload();
  await openWorkspaceTab(page, "details");
  await expect(apartmentPage.notesInput).toHaveValue(APARTMENT_NOTE);
});

test("move between apartments of the same building", async ({ page, api }) => {
  const building = await seedBuilding(api, await seedCustomer(api));
  const firstApartment = await seedApartment(api, building);
  const secondApartment = await seedApartment(api, building);
  const apartmentPage = createApartmentPage(page);

  await apartmentPage.goto(building.id, firstApartment.id);
  await apartmentPage.nextButton.click();

  await expect(page).toHaveURL(buildApartmentRoute(building.id, secondApartment.id));
});

test("returning from an apartment restores the building list search and stage filter", async ({
  page,
  api,
}) => {
  const building = await seedBuilding(api, await seedCustomer(api));
  const apartment = await seedApartment(api, building);
  const projectPage = createProjectPage(page);

  await projectPage.goto(building.id);
  await openWorkspaceTab(page, "apartments");
  await projectPage.statusTab(PROJECT_STATUS_NAMES.NOT_STARTED).click();
  await projectPage.apartmentSearch.fill(apartment.name);
  await projectPage.findApartmentRow(apartment.name).getByText(apartment.name).click();

  await expect(page).toHaveURL(buildApartmentRoute(building.id, apartment.id));
  await page.getByRole("link", { name: /חזרה לבניין$/ }).click();
  await expect(page.getByRole("tab", { name: "דירות", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(projectPage.apartmentSearch).toHaveValue(apartment.name);
  await expectTabSelected(projectPage.statusTab(PROJECT_STATUS_NAMES.NOT_STARTED));
  await expect(projectPage.findApartmentRow(apartment.name)).toBeVisible();
});

test("default building apartments to name ascending and retain an explicit sort with filters", async ({
  api,
  page,
}) => {
  const building = await seedBuilding(api, await seedCustomer(api));
  const customer = await seedCustomer(api);
  for (const [number, floor] of [
    ["10", 1],
    ["2", 3],
    ["1", 2],
  ] as const) {
    await api.createApartment(building.id, {
      customerId: customer.id,
      customerFloor: floor,
      customerApartment: number,
    });
  }
  const ui = createProjectPage(page);
  await page.setViewportSize({ width: 1440, height: 920 });
  await ui.goto(building.id);
  await openWorkspaceTab(page, "apartments");
  const sort = page.getByRole("combobox", { name: "מיון דירות" });
  const names = page.getByText(/^דירה (1|2|10)$/);
  await expect(names).toHaveText(["דירה 1", "דירה 2", "דירה 10"]);
  await expect(sort).toHaveText("שם הדירה (א–ת)");
  await expect(page).not.toHaveURL(/apartmentSort/);

  await ui.statusTab(PROJECT_STATUS_NAMES.NOT_STARTED).click();
  await ui.apartmentSearch.fill("דירה");
  for (const [label, order, value] of [
    ["שם הדירה (ת–א)", ["דירה 10", "דירה 2", "דירה 1"], "desc"],
    ["שם הדירה (א–ת)", ["דירה 1", "דירה 2", "דירה 10"], "asc"],
    ["שם הדירה (ת–א)", ["דירה 10", "דירה 2", "דירה 1"], "desc"],
  ] as const) {
    await sort.click();
    await page.getByRole("option", { name: label, exact: true }).click();
    await expect(names).toHaveText([...order]);
    await expect(page).toHaveURL(new RegExp(`apartmentSort=${value}`));
  }
  await page.reload();
  await expect(names).toHaveText(["דירה 10", "דירה 2", "דירה 1"]);
  await expect(ui.apartmentSearch).toHaveValue("דירה");
  await expectTabSelected(ui.statusTab(PROJECT_STATUS_NAMES.NOT_STARTED));
});

for (const viewport of [
  { width: 1440, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`apartment rows scroll inside their own viewport at ${viewport.width}px`, async ({
    api,
    page,
  }) => {
    const customer = await seedCustomer(api);
    const building = await seedBuilding(api, customer);
    // A real overflowing list also verifies that scrolling is not dependent on fixture markup.
    for (let i = 1; i <= 24; i++) {
      await api.createApartment(building.id, {
        customerId: customer.id,
        customerApartment: createApartmentNumber(),
        customerFloor: 1,
      });
    }
    await page.setViewportSize(viewport);
    await createProjectPage(page).goto(building.id);
    await openWorkspaceTab(page, "apartments");
    const panel = page.getByRole("tabpanel", { name: "דירות", exact: true });
    const viewportElement = panel.locator('[data-app-scroll-region="apartment-rows"]');
    const sort = page.getByRole("combobox", { name: "מיון דירות" });
    await expect(sort).toBeInViewport();
    if (viewport.width >= 1000) {
      const gap = await panel.locator("[data-apartment-filters]").evaluate(el => {
        const [first, second] = Array.from(el.children, item => item.getBoundingClientRect()).sort(
          (a, b) => a.left - b.left,
        );
        return second.left - first.right;
      });
      expect(gap).toBeGreaterThanOrEqual(5);
      expect(gap).toBeLessThanOrEqual(7);
    }
    await expect
      .poll(() => viewportElement.evaluate(el => el.scrollHeight - el.clientHeight))
      .toBeGreaterThan(100);
    const positions = () =>
      viewportElement.evaluate(el => {
        const positions = [window.scrollY];
        for (let parent = el.parentElement; parent; parent = parent.parentElement)
          positions.push(parent.scrollTop);
        return positions;
      });
    const before = await positions();
    await viewportElement.hover();
    await page.mouse.wheel(0, 420);
    await expect.poll(() => viewportElement.evaluate(el => el.scrollTop)).toBeGreaterThan(100);
    expect(await positions()).toEqual(before);
    await expect(sort).toBeInViewport();
    await expect(page.getByRole("tab", { name: "דירות", exact: true })).toBeInViewport();
  });
}
