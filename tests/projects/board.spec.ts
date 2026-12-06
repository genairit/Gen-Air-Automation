import {
  seedBuilding,
  seedCustomer,
  seedApartment,
  seedStandaloneProject,
  buildStandaloneProjectInput,
} from "../../src/api/seed-data.ts";

import { devices } from "@playwright/test";
import { ROUTES } from "../../src/constants/routes.constant.ts";
import { createBoardPage } from "../../src/pages/board.page.ts";
import { createJennyPage } from "../../src/pages/jenny.page.ts";
import { BOARD_COPY } from "../../src/constants/copy.constant.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { HTTP_METHODS } from "../../src/constants/http.constant.ts";
import { createProjectPage } from "../../src/pages/project.page.ts";
import { PROJECT_PAGE_COPY } from "../../src/constants/copy.constant.ts";
import { buildProjectRoute } from "../../src/utilities/route.utility.ts";
import { buildProjectStagePath } from "../../src/utilities/api-path.utility.ts";
import { STAGE_REASON_COPY } from "../../src/constants/stage-reason.constant.ts";
import { openWorkspaceTab } from "../../src/pages/project-workspace.component.ts";
import { PROJECT_TYPE_NAMES, PROJECT_STATUS_NAMES } from "../../src/constants/domain.constant.ts";

const TIMELINE_ENTRIES_AFTER_ONE_CHANGE = 2;

const { defaultBrowserType: _browserType, ...PHONE } = devices["Pixel 7"];

test("the board has no manager filter and retains project type filtering", async ({
  page,
  api,
}) => {
  const boardPage = createBoardPage(page);
  const customer = await seedCustomer(api);
  const building = await seedBuilding(api, customer);
  const commercial = await seedStandaloneProject(api, customer);

  await boardPage.goto();

  await expect(page.getByText("כל המנהלים", { exact: true })).toHaveCount(0);
  await expect(boardPage.typeFilter).toBeVisible();
  await expect(boardPage.statusFilter).toBeVisible();
  await expect(boardPage.searchBox).toBeVisible();

  await boardPage.typeFilter
    .getByRole("button", { name: PROJECT_TYPE_NAMES.COMMERCIAL, exact: true })
    .click();
  await boardPage.searchBox.fill(building.name);

  await expect(boardPage.card.getByText(BOARD_COPY.NO_RESULTS)).toBeVisible();
  const buildings = boardPage.card.getByRole("region", { name: "תיקי בנייה רוויה", exact: true });
  await expect(buildings).toHaveCount(0);
  await expect(boardPage.findRow(building.name)).toHaveCount(0);
  await boardPage.statusFilter.click();
  await expect(boardPage.statusOption(BOARD_COPY.ALL_STATUSES, 0)).toBeVisible();
  await boardPage.statusFilter.press("Escape");

  await boardPage.searchBox.fill(commercial.name);

  await expect(boardPage.findRow(commercial.name)).toBeVisible();
  await expect(buildings).toHaveCount(0);
  await boardPage.statusFilter.click();
  await expect(boardPage.statusOption(BOARD_COPY.ALL_STATUSES, 1)).toBeVisible();
  await boardPage.statusOption(PROJECT_STATUS_NAMES.COMPLETED, 0).click();
  await expect(boardPage.card.getByText(BOARD_COPY.NO_RESULTS)).toBeVisible();
  await boardPage.statusFilter.click();
  await boardPage.statusOption(BOARD_COPY.ALL_STATUSES, 1).click();
  await expect(boardPage.findRow(commercial.name)).toBeVisible();
});

test("a new project is counted under its status and found by search", async ({ page, api }) => {
  const boardPage = createBoardPage(page);
  const project = await seedStandaloneProject(api, await seedCustomer(api));
  const notStartedCount = await api.countProjectsInStage(PROJECT_STATUS_NAMES.NOT_STARTED);

  await boardPage.goto();

  await expect(boardPage.statusFilter).toHaveValue(BOARD_COPY.ALL_STATUSES);
  await boardPage.statusFilter.focus();
  await boardPage.statusFilter.press("ArrowDown");
  await expect(page.getByRole("listbox")).toBeVisible();
  await boardPage.statusFilter.press("Tab");
  await expect(boardPage.newProjectButton).toBeFocused();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await boardPage.statusFilter.click();
  await expect(page.getByRole("option")).toHaveCount(Object.keys(PROJECT_STATUS_NAMES).length + 1);
  for (const name of [BOARD_COPY.ALL_STATUSES, ...Object.values(PROJECT_STATUS_NAMES)]) {
    await expect(boardPage.statusOption(name)).toBeVisible();
  }
  await boardPage.statusOption(PROJECT_STATUS_NAMES.NOT_STARTED, notStartedCount).click();
  await expect(boardPage.statusFilter).toHaveValue(PROJECT_STATUS_NAMES.NOT_STARTED);
  await boardPage.searchBox.fill(project.name);

  await expect(boardPage.findRow(project.name)).toBeVisible();
  await expect(boardPage.card.getByRole("link")).toHaveCount(1);
});

test("the board lists buildings but not their apartments", async ({ page, api }) => {
  const boardPage = createBoardPage(page);
  const building = await seedBuilding(api, await seedCustomer(api));
  const apartment = await seedApartment(api, building);

  await boardPage.goto();
  await boardPage.searchBox.fill(building.code);

  await expect(boardPage.findRow(building.name)).toBeVisible();
  await expect(boardPage.findRow(apartment.code)).toHaveCount(0);
});

test("open a project from the board, change its stage in details, and see the status dropdown and timeline update", async ({
  page,
  api,
}) => {
  const boardPage = createBoardPage(page);
  const projectPage = createProjectPage(page);
  const customer = await seedCustomer(api);
  const unrelatedProject = await seedStandaloneProject(api, customer);
  const inProgressStage = await api.findProjectStage(PROJECT_STATUS_NAMES.IN_PROGRESS);
  const response = await api.send(HTTP_METHODS.PATCH, buildProjectStagePath(unrelatedProject.id), {
    stageId: inProgressStage.id,
  });
  expect(response.ok()).toBe(true);
  const project = await seedStandaloneProject(api, customer);

  await boardPage.goto();
  await boardPage.searchBox.fill(project.name);
  await expect(boardPage.card.getByRole("link")).toHaveCount(1);
  await expect(boardPage.findRow(project.name).getByRole("combobox")).toHaveCount(0);
  await boardPage.findRow(project.name).click();
  await expect(page).toHaveURL(buildProjectRoute(project.id));
  await projectPage.changeStage(PROJECT_STATUS_NAMES.IN_PROGRESS);
  await expect(projectPage.stagePicker).toHaveValue(PROJECT_STATUS_NAMES.IN_PROGRESS);
  await expect
    .poll(async () => (await api.getProject(project.id)).stage.name)
    .toBe(PROJECT_STATUS_NAMES.IN_PROGRESS);

  await openWorkspaceTab(page, "history");
  const timelineEntries = projectPage.timeline.getByRole("listitem");

  await expect(timelineEntries).toHaveCount(TIMELINE_ENTRIES_AFTER_ONE_CHANGE);
  await expect(
    timelineEntries.filter({
      has: page.getByText(PROJECT_STATUS_NAMES.IN_PROGRESS, { exact: true }),
    }),
  ).toHaveCount(1);

  await boardPage.goto();
  await boardPage.searchBox.fill(project.name);

  const filteredCount = await api.countProjectsInStage(
    PROJECT_STATUS_NAMES.IN_PROGRESS,
    project.name,
  );
  const globalCount = await api.countProjectsInStage(PROJECT_STATUS_NAMES.IN_PROGRESS);

  expect(filteredCount).toBe(1);
  expect(globalCount).toBeGreaterThan(filteredCount);
  await boardPage.statusFilter.click();
  await boardPage.statusOption(PROJECT_STATUS_NAMES.IN_PROGRESS, filteredCount).click();
  await expect(boardPage.statusFilter).toHaveValue(PROJECT_STATUS_NAMES.IN_PROGRESS);

  await expect(boardPage.findRow(project.name)).toBeVisible();
  await expect(boardPage.findRow(unrelatedProject.name)).toHaveCount(0);

  await boardPage.searchBox.clear();

  await boardPage.statusFilter.click();
  await expect(boardPage.statusOption(PROJECT_STATUS_NAMES.IN_PROGRESS, globalCount)).toBeVisible();
  await boardPage.statusFilter.press("Escape");
  await expect(boardPage.findRow(project.name)).toBeVisible();
  await expect(boardPage.findRow(unrelatedProject.name)).toBeVisible();
});

test("clicking a board row opens the project page", async ({ page, api }, info) => {
  const boardPage = createBoardPage(page);
  const project = await seedStandaloneProject(api, await seedCustomer(api));

  await boardPage.goto();
  await boardPage.searchBox.fill(project.name);
  await expect(boardPage.findRow(project.name)).toBeVisible();
  await page.screenshot({ path: info.outputPath("board-desktop.png") });
  await boardPage.findRow(project.name).click();

  await expect(page).toHaveURL(buildProjectRoute(project.id));
});

test.describe("mobile layout", () => {
  test.use(PHONE);

  test("the board lists projects on a phone", async ({ page, api }, info) => {
    const boardPage = createBoardPage(page);
    const project = await seedStandaloneProject(api, await seedCustomer(api));

    await boardPage.goto();
    await expect(page.getByText("כל המנהלים", { exact: true })).toHaveCount(0);
    await expect(boardPage.typeFilter).toBeVisible();
    await expect(boardPage.statusFilter).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await boardPage.searchBox.fill(project.name);

    await expect(page.getByText(project.name)).toBeVisible();
    await expect(
      page
        .getByRole("link", { name: project.name, exact: true })
        .locator("xpath=ancestor::section[1]")
        .getByText(`${PROJECT_PAGE_COPY.STAGE_PREFIX} ${PROJECT_STATUS_NAMES.NOT_STARTED}`, {
          exact: true,
        }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: project.name, exact: true }).getByRole("combobox"),
    ).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("board-phone.png") });
    await page.getByText(project.name).click();
    await expect(page).toHaveURL(buildProjectRoute(project.id));
  });
});

for (const width of [1280, 390]) {
  test(`responsive board shows a single case grid, finds addresses and keeps Jenny available at ${width}px`, async ({
    page,
    api,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const customer = await seedCustomer(api);
    const building = await seedBuilding(api, customer);
    const apartment = await seedApartment(api, building);
    await seedApartment(api, building);
    const board = createBoardPage(page);
    const second = await seedStandaloneProject(api, customer);
    await board.goto();
    await board.searchBox.fill(customer.name);
    const link = board.findRow(building.name);
    const cards = board.card.getByRole("link");
    await expect(cards).toHaveCount(2);
    await expect(board.newProjectButton).toHaveCount(1);
    await expect(
      board.card.getByRole("button", { name: "תיק בנייה רוויה", exact: true }),
    ).toHaveCount(0);
    await expect(
      board.card.getByRole("heading", { name: /^(תיקי בנייה רוויה|תיקים)$/ }),
    ).toHaveCount(0);
    await expect(board.card.getByText(/מציג \d+ מתוך \d+/)).toHaveCount(0);
    const firstCard = link.locator("xpath=ancestor::section[1]");
    await expect(firstCard).toContainText(PROJECT_TYPE_NAMES.RESIDENTIAL_BUILDING);
    await expect(firstCard).toContainText("2 דירות");
    const other = board.findRow(second.name);
    const sameGrid = firstCard.locator("..");
    await expect(sameGrid.getByRole("link", { name: second.name, exact: true })).toBeVisible();
    const [a, b] = await Promise.all(
      [link, other].map(card => card.locator("xpath=ancestor::section[1]").boundingBox()),
    );
    if (!a || !b) throw new Error("Building cards missing geometry");
    if (width === 390) {
      expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(Math.min(a.height, b.height));
    } else {
      expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(Math.min(a.width, b.width));
    }
    await board.searchBox.fill(building.code);
    await expect(cards).toHaveCount(1);
    await expect(link).toBeVisible();
    await expect(board.card.getByRole("link", { name: apartment.name, exact: true })).toHaveCount(
      0,
    );
    const target = buildProjectRoute(building.id) + "?tab=apartments";
    await expect(link).toHaveAttribute("href", target);
    await link.click();
    await expect(page).toHaveURL(target);
    await page.goBack();
    const project = await api.send(HTTP_METHODS.GET, `/project/${building.id}`);
    const { address } = (await project.json()) as { address: string };
    expect(address).toBeTruthy();
    await board.searchBox.fill(address);
    await expect(link).toBeVisible();
    await expect(link.locator("xpath=ancestor::section[1]")).toContainText(address);
    const jenny = createJennyPage(page);
    await jenny.openProject(building.name);
    await expect(jenny.input).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(jenny.dialog).toBeHidden();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
    await board.typeFilter
      .getByRole("button", { name: PROJECT_TYPE_NAMES.RESIDENTIAL_BUILDING, exact: true })
      .click();
    await board.newProjectButton.click();
    await expect(page.getByRole("combobox", { name: "בחירת סוג תיק" })).toHaveValue(
      PROJECT_TYPE_NAMES.RESIDENTIAL_BUILDING,
    );
  });
}

test("a board card changes stage while preserving the waiting-reason requirement", async ({
  api,
  page,
}) => {
  const project = await seedStandaloneProject(api, await seedCustomer(api));
  const board = createBoardPage(page);
  await board.goto();
  await board.searchBox.fill(project.name);
  const stage = (name: string) =>
    page.getByRole("button", { name: `שינוי שלב עבור ${project.name}: שלב: ${name}`, exact: true });
  const wait = PROJECT_STATUS_NAMES.WAITING_RESPONSE;
  const openWaiting = async () => {
    await stage(PROJECT_STATUS_NAMES.NOT_STARTED).click();
    await page.getByRole("menuitem", { name: `שלב: ${wait}`, exact: true }).click();
  };
  await openWaiting();
  const reason = page.getByRole("dialog", { name: STAGE_REASON_COPY.TITLE, exact: true });
  await reason.getByRole("button", { name: STAGE_REASON_COPY.CANCEL }).click();
  await expect(stage(PROJECT_STATUS_NAMES.NOT_STARTED)).toBeVisible();
  await openWaiting();
  await reason.getByRole("textbox").fill("ממתינים לאישור התקציב");
  await reason.getByRole("button", { name: STAGE_REASON_COPY.CONFIRM }).click();
  await expect(stage(wait)).toBeVisible();
  expect((await api.getProject(project.id)).stage.name).toBe(wait);
  await expect(page).toHaveURL(ROUTES.BOARD);
});

test("sort project board names naturally without clearing the active search", async ({
  api,
  page,
}) => {
  const customer = await seedCustomer(api);
  const input = await buildStandaloneProjectInput(api, customer);
  for (const suffix of ["10", "2", "1"])
    await api.createProject({ ...input, name: `${input.name} ${suffix}` });
  const board = createBoardPage(page);
  await board.goto();
  await board.searchBox.fill(input.name);
  const sort = page.getByRole("combobox", { name: "מיון תיקים" });
  const links = board.card.getByRole("link").filter({ hasText: input.name });
  for (const [label, order] of [
    ["שם התיק (א–ת)", ["1", "2", "10"]],
    ["שם התיק (ת–א)", ["10", "2", "1"]],
  ] as const) {
    await sort.click();
    await page.getByRole("option", { name: label }).click();
    await expect(links).toHaveText(order.map(suffix => `${input.name} ${suffix}`));
    await expect(board.searchBox).toHaveValue(input.name);
  }
});
