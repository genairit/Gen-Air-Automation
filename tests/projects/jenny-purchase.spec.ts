import { randomUUID } from "node:crypto";
import { createJennyPage } from "../../src/pages/jenny.page.ts";
import { createBoardPage } from "../../src/pages/board.page.ts";
import { isRecord } from "../../src/utilities/guard.utility.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { seedCustomer, seedStandaloneProject } from "../../src/api/seed-data.ts";
import { HTTP_METHODS, HTTP_STATUS } from "../../src/constants/http.constant.ts";

const EQUIPMENT = "ARUM220LTE5";
const MATERIAL = "EQ-LG-ARUM220LTE5";

test("Jenny generates an unsaved purchase draft from the board and opens the existing editor and preview", async ({
  api,
  page,
}) => {
  const project = await seedStandaloneProject(api, await seedCustomer(api));
  const catalogue = await api.send(
    HTTP_METHODS.GET,
    `/catalogue-item?search=${EQUIPMENT}&brand=LG`,
  );
  expect(catalogue.status()).toBe(HTTP_STATUS.OK);
  const items: unknown = await catalogue.json();
  const equipment = Array.isArray(items)
    ? items.find(item => isRecord(item) && item.sku === EQUIPMENT)
    : null;
  if (!isRecord(equipment) || typeof equipment.id !== "string") {
    throw new Error("Missing catalogue equipment with a saved material breakdown");
  }

  const estimate = await api.send(HTTP_METHODS.POST, "/engineering-estimates", {
    projectId: project.id,
    name: "כתב כמויות לקראת רכש",
    areas: [
      {
        id: randomUUID(),
        name: "קומה ראשונה",
        repeatCount: 1,
        lines: [{ id: randomUUID(), catalogueItemId: equipment.id, quantity: "2" }],
      },
    ],
  });
  expect(estimate.status()).toBe(HTTP_STATUS.CREATED);
  const documents = `/project-boq/${project.id}/documents`;
  const before = await api.send(HTTP_METHODS.GET, documents);
  expect(before.status()).toBe(HTTP_STATUS.OK);
  expect(await before.json()).toEqual([]);

  await page.setViewportSize({ width: 1680, height: 1000 });
  await createBoardPage(page).goto();
  const jenny = createJennyPage(page);
  await jenny.openProject(project.name);
  await jenny.ask("הכיני טיוטת רכש");
  const draftPath = `/project-boq/${project.id}/jenny-draft`;
  let draftRequests = 0;
  page.on("request", request => {
    if (request.url().endsWith(draftPath) && request.method() === HTTP_METHODS.POST) {
      draftRequests += 1;
    }
  });
  const draft = page.waitForResponse(
    response =>
      response.url().endsWith(draftPath) && response.request().method() === HTTP_METHODS.POST,
  );
  await jenny.dialog.getByRole("button", { name: "כן, מלאי את הטבלה", exact: true }).click();
  const generated = await draft;
  expect(generated.status()).toBe(HTTP_STATUS.CREATED);
  expect(await generated.json()).toMatchObject({
    lines: expect.arrayContaining([
      expect.objectContaining({ materialCode: MATERIAL, requiredQuantity: "2" }),
    ]),
  });
  await expect(page).toHaveURL(/\/$/);
  const stillEmpty = await api.send(HTTP_METHODS.GET, documents);
  expect(await stillEmpty.json()).toEqual([]);

  const openEditor = jenny.dialog.getByRole("button", {
    name: "פתיחה בטבלת כתב הרכש",
    exact: true,
  });
  await expect(openEditor).toBeVisible();
  await jenny.dialog.getByRole("button", { name: "סגירה", exact: true }).click();
  await expect(jenny.dialog).toBeHidden();
  await expect(jenny.launcher).toBeFocused();
  await jenny.launcher.click();
  await openEditor.click();
  await expect(page).toHaveURL(new RegExp(`/project-boqs/${project.id}(?:[/?].*)?$`));
  const preview = page.getByRole("article", { name: "תצוגה מקדימה של כתב הרכש" });
  const row = preview.getByRole("row").filter({ hasText: MATERIAL });
  await expect(preview).toContainText(project.name);
  await expect(row.getByRole("cell", { name: /^2(?:\.0+)?\s/ })).toBeVisible();
  await expect(page.getByText("שינויים שטרם נשמרו", { exact: true })).toBeVisible();
  await expect(jenny.launcher).toHaveCount(0);
  expect(draftRequests).toBe(1);
  expect(await (await api.send(HTTP_METHODS.GET, documents)).json()).toEqual([]);
});
