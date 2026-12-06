import {
  readRecordRows,
  readDriveContents,
  readResponseRecord,
} from "../../src/api/existing-drive-folder.api.ts";

import {
  legacyDriveItem,
  registerLegacyDriveItems,
} from "../../src/environment/existing-drive-fixtures.ts";

import {
  RESIDENTIAL_PLAN,
  commercialPlanPdf,
  residentialPlanPdf,
  architectReceiptPath,
} from "../../src/environment/fake-architect-responses.ts";

import { join } from "node:path";
import type { Page } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import type { TGenAirApi } from "../../src/api/gen-air-api.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { createProjectPage } from "../../src/pages/project.page.ts";
import { QUOTATION } from "../../src/constants/quotation.constant.ts";
import { USER_ROLES } from "../../src/constants/user-role.constant.ts";
import { TEST_USERS } from "../../src/constants/test-users.constant.ts";
import { PERMISSIONS } from "../../src/constants/permission.constant.ts";
import { buildProjectRoute } from "../../src/utilities/route.utility.ts";
import { buildTextPdf } from "../../src/environment/jenny-drive-fixture.ts";
import { withRolePermissions } from "../../src/environment/role-permissions.ts";
import { HTTP_METHODS, HTTP_STATUS } from "../../src/constants/http.constant.ts";
import { openWorkspaceTab } from "../../src/pages/project-workspace.component.ts";
import { readImportWorkbook } from "../../src/utilities/apartment-import.utility.ts";
import { createTestDatabaseClient } from "../../src/environment/test-database-client.ts";
import { URLS, AUTOMATION_DIRECTORIES } from "../../src/constants/environment.constant.ts";
import { quotationPage, quotationWrite, saveQuotation } from "../../src/api/quotation.api.ts";
import { seedBuilding, seedCustomer, seedStandaloneProject } from "../../src/api/seed-data.ts";
import { DRIVE_MANAGEMENT_COPY as COPY } from "../../src/constants/drive-management.constant.ts";

const GENERIC_ITEM_ID = "3040587e-87e8-59ba-af32-5dd19177ede9";
const ensureGenericCatalogueItem = async () => {
  const db = createTestDatabaseClient();
  await db.connect();
  try {
    await db.query(
      `INSERT INTO catalogue_items
      (id,sku,description,unit,price,capacity_btu,brand,system_type,equipment_role,equipment_types,status,preference,includes_remote,includes_thermostat)
      VALUES ($1,'000','פריט כללי','יח׳',0,NULL,'','','other','[]','active','',FALSE,FALSE)
      ON CONFLICT (id) DO NOTHING`,
      [GENERIC_ITEM_ID],
    );
    const { rows } = await db.query("SELECT sku FROM catalogue_items WHERE id=$1", [
      GENERIC_ITEM_ID,
    ]);
    expect(rows).toEqual([{ sku: "000" }]);
  } finally {
    await db.end();
  }
};
async function savedItem(
  api: TGenAirApi,
  sku: string,
): Promise<{ id: string; sku: string; price: string }> {
  const response = await api.send(
    HTTP_METHODS.GET,
    `/catalogue-item/directory?search=${encodeURIComponent(sku)}`,
  );
  expect(response.ok()).toBe(true);
  const item = (await response.json()).items.find((item: { sku: string }) => item.sku === sku);
  if (!item) throw new Error(`Missing migrated catalogue item ${sku}`);
  return item;
}
async function measuredPlan(api: TGenAirApi) {
  await ensureGenericCatalogueItem();
  const receiptId = randomUUID();
  const quantity = 2;
  return {
    receiptId,
    buffer: commercialPlanPdf(receiptId, "priced"),
    catalogueItemId: (await savedItem(api, "MC-54000")).id,
    description: "יחידה פנימית",
    quantity,
    price: 900,
    total: quantity * 900,
    internalCost: 570 * quantity + 10,
  };
}
const architectJenny = (page: Page) => page.getByRole("dialog", { name: "ג׳ני", exact: true });
const trackQuotation = (page: Page) =>
  page.getByRole("button", { name: "כתב כמויות עם ג׳ני", exact: true });
const analysisRegion = (page: Page) =>
  page.getByRole("region", { name: "כתב כמויות מהתוכניות", exact: true });

const plan = {
  name: "תוכנית אדריכלית.pdf",
  mimeType: "application/pdf",
  buffer: buildTextPdf(["Architectural floor plan without measured equipment quantities"]),
};
const supplementaryImage = {
  name: "פרט אדריכלי.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0NkAAAAASUVORK5CYII=",
    "base64",
  ),
};

const provisionDrive = async (api: TGenAirApi, id: string): Promise<string> => {
  const response = await api.send(HTTP_METHODS.POST, `/project-drive/${id}/provision`);
  const project = await readResponseRecord(response);
  if (typeof project.driveFolderId !== "string") throw new Error("Project Drive folder missing");
  return project.driveFolderId;
};

const listQuotations = async (api: TGenAirApi, id: string) =>
  quotationPage(await api.send(HTTP_METHODS.GET, `/quotation/project/${id}`));

const selectUploadFolder = async (page: Page, ...folders: string[]) => {
  await openWorkspaceTab(page, "files");
  await page.getByRole("button", { name: COPY.CHOOSE, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const back = dialog.getByRole("button", { name: COPY.BACK, exact: true });
  if ((await back.isVisible()) && (await back.isEnabled())) await back.click();
  for (const name of folders) await dialog.getByRole("button", { name, exact: true }).click();
  await dialog.getByRole("button", { name: COPY.SELECT, exact: true }).click();
};

const generate = async (api: TGenAirApi, projectId: string, folderId: string, fileId: string) => {
  const response = await api.send(
    HTTP_METHODS.POST,
    `/project-drive/${projectId}/architect-draft/retry`,
    { folderId, fileIds: [fileId] },
  );
  expect(response.status()).toBe(204);
};

const estimateById = async (api: TGenAirApi, id: unknown) => {
  expect(typeof id).toBe("string");
  const response = await api.send(HTTP_METHODS.GET, `/engineering-estimates/${id}`);
  expect(response.status()).toBe(200);
  return readResponseRecord(response);
};
const approveEstimate = (api: TGenAirApi, estimate: Record<string, unknown>) =>
  api.send(HTTP_METHODS.POST, `/engineering-estimates/${estimate.id}/approve`, {
    version: estimate.version,
  });
const approveAndReadQuote = async (api: TGenAirApi, estimate: Record<string, unknown>) => {
  const approved = await approveEstimate(api, estimate);
  expect(approved.status(), await approved.text()).toBe(200);
  const result = await readResponseRecord(approved);
  expect(result).toMatchObject({ status: "approved", quotationId: expect.any(String) });
  const quote = await api.send(HTTP_METHODS.GET, `/quotation/${result.quotationId}`);
  expect(quote.ok()).toBe(true);
  return readResponseRecord(quote);
};
const noQuotes = async (api: TGenAirApi, id: string) =>
  expect((await listQuotations(api, id)).items).toEqual([]);

const startWithJenny = async (page: Page, files: typeof plan | (typeof plan)[]) => {
  await openWorkspaceTab(page, "files");
  await trackQuotation(page).click();
  const panel = architectJenny(page);
  const picker = panel.locator('input[type=file][aria-label="בחירת קבצים"]');
  await expect(picker).toBeEnabled();
  await picker.setInputFiles(files);
  await panel.getByRole("button", { name: "יצירת כתב כמויות", exact: true }).click();
};

test("uploading plans is passive and Jenny explicitly starts one draft from multiple files", async ({
  api,
  openPageAs,
}) => {
  const page = await openPageAs(TEST_USERS[USER_ROLES.ENGINEER]);
  const project = await seedBuilding(api, await seedCustomer(api));
  await provisionDrive(api, project.id);
  await page.goto(buildProjectRoute(project.id));
  await selectUploadFolder(page, "מהאדריכל");
  const ui = createProjectPage(page);
  await ui.uploadInput.setInputFiles([plan, supplementaryImage]);
  await expect(ui.driveCard.getByText(COPY.UPLOAD_SUCCESS, { exact: true })).toBeVisible();
  await expect(architectJenny(page)).toBeHidden();
  expect((await listQuotations(api, project.id)).items).toEqual([]);
  await trackQuotation(page).click();
  const panel = architectJenny(page);
  const drop = panel.getByText("גרירת תוכניות לכאן", { exact: true });
  const transfer = await page.evaluateHandle(
    items => {
      const data = new DataTransfer();
      for (const item of items)
        data.items.add(new File([Uint8Array.from(item.bytes)], item.name, { type: item.type }));
      return data;
    },
    [plan, supplementaryImage].map(file => ({
      name: file.name,
      type: file.mimeType,
      bytes: [...file.buffer],
    })),
  );
  await expect(panel.locator('input[type=file][aria-label="בחירת קבצים"]')).toBeEnabled();
  await drop.dispatchEvent("drop", { dataTransfer: transfer });
  await expect(panel.getByRole("checkbox", { name: plan.name })).toBeChecked();
  await expect(panel.getByRole("checkbox", { name: supplementaryImage.name })).toBeChecked();
  expect((await listQuotations(api, project.id)).items).toEqual([]);
  const create = panel.getByRole("button", { name: "יצירת כתב כמויות", exact: true });
  await page.route(
    "**/architect-draft/retry",
    route =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ message: "נסו שוב" }),
      }),
    { times: 1 },
  );
  await create.click();
  await expect(panel.getByRole("alert")).toContainText("נסו שוב");
  await expect(panel.getByRole("checkbox", { name: plan.name })).toBeChecked();
  await create.click();

  await expect(
    architectJenny(page).getByRole("link", { name: "פתיחת כתב הכמויות", exact: true }),
  ).toBeVisible();
  await noQuotes(api, project.id);
});

test("uploaded commercial PDF is queued, analyzed and priced once using its quotation rules", async ({
  api,
  apiAs,
  page,
  request,
}) => {
  const project = await seedStandaloneProject(api, await seedCustomer(api));
  await provisionDrive(api, project.id);
  const contents = await readResponseRecord(await readDriveContents(api, project.id));
  const folder = readRecordRows(contents, "folders").find(entry => entry.name === "מהאדריכל");
  if (typeof folder?.id !== "string") throw new Error("Missing architect folder");
  const expected = await measuredPlan(api);
  const { buffer } = expected;
  const statusPath = `/quotation/project/${project.id}/architect-analysis`;
  const uploadUrl = new URL(`/project-drive/${project.id}/files`, URLS.BACKEND);
  uploadUrl.searchParams.set("folderId", folder.id);
  const uploaded = await request.post(uploadUrl.href, {
    headers: { Authorization: `Bearer ${api.session.accessToken}` },
    multipart: { files: { name: "floor-plan.pdf", mimeType: "application/pdf", buffer } },
  });
  expect(uploaded.status()).toBe(201);
  expect(uploaded.headers()["x-genair-architect-draft"]).toBeUndefined();
  const [{ id: sourceId }] = await uploaded.json();
  await generate(api, project.id, folder.id, sourceId);
  const initial = await readResponseRecord(await api.send(HTTP_METHODS.GET, statusPath));
  expect(["queued", "running"]).toContain(initial.state);
  expect(initial.quotationId).toBeNull();
  await noQuotes(api, project.id);
  await page.goto(buildProjectRoute(project.id) + "?tab=files");
  await expect(analysisRegion(page)).toBeHidden();
  await trackQuotation(page).click();
  const statusView = architectJenny(page).getByRole("region", {
    name: "כתב כמויות מהתוכניות",
  });
  await expect(statusView.getByRole("status")).toHaveText("כתב הכמויות מוכן לבדיקה", {
    timeout: 35000,
  });
  const receipt = JSON.parse(await readFile(architectReceiptPath(expected.receiptId), "utf8"));
  expect(receipt).toEqual({
    sourceId,
    sha256: createHash("sha256").update(buffer).digest("hex"),
  });
  const result = await readResponseRecord(await api.send(HTTP_METHODS.GET, statusPath));
  expect(result).toMatchObject({
    state: "ready",
    quotationId: null,
    estimateId: expect.any(String),
    questions: [],
  });
  await noQuotes(api, project.id);
  const estimate = await estimateById(api, result.estimateId);
  const engineer = await apiAs(TEST_USERS[USER_ROLES.ENGINEER]);
  expect((await approveEstimate(engineer, estimate)).status()).toBe(403);
  await noQuotes(api, project.id);
  const lead = await apiAs(TEST_USERS[USER_ROLES.ENGINEERING_LEAD]);
  const [first, second] = await Promise.all([
    approveAndReadQuote(lead, estimate),
    approveAndReadQuote(lead, estimate),
  ]);
  const quote = first;
  const quoteId = quote.id as string;
  expect(second.id).toBe(quoteId);
  expect((await listQuotations(api, project.id)).items.map(item => item.id)).toEqual([quoteId]);
  const sections = readRecordRows(quote, "sections");
  expect(sections).toHaveLength(1);
  const items = readRecordRows(sections[0], "items");
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    catalogueItemId: expected.catalogueItemId,
    description: expect.stringContaining(expected.description),
  });
  expect(items[0].sku).toBe("MC-54000");
  expect(Number(items[0].quantity)).toBe(expected.quantity);
  expect(Number(items[0].quotedPrice)).toBe(expected.price);
  expect(Number((quote.totals as { subtotal: string }).subtotal)).toBe(expected.total);
  const workbookPath = `${statusPath}/commercial-costing`;
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    architectJenny(page)
      .getByRole("button", { name: "הורדת גיליון תמחור פנימי", exact: true })
      .click(),
  ]);
  expect(download.suggestedFilename()).toBe("commercial-costing.xlsx");
  const workbook = await readImportWorkbook(await readFile(await download.path()));
  const sheet = workbook.worksheets[1];
  expect(sheet.views[0].rightToLeft).toBe(true);
  expect(sheet.getCell("G2").value).toBe("M-04");
  expect(sheet.getCell("H2").value).toBe("2");
  expect(sheet.getCell("K2").value).toBe("supplier-02");
  expect(sheet.getCell("L2").value).toBe(sourceId);
  expect(sheet.getCell("M2").value).toBe(2);
  expect(sheet.getCell("R2").value).toMatchObject({
    formula: "ROUND(E2*P2,2)",
    result: expected.total,
  });
  expect(sheet.getCell("Q4").value).toMatchObject({ result: expected.internalCost });
  expect(sheet.getCell("R6").value).toMatchObject({ result: expected.total * 0.18 });
  expect(sheet.getCell("R7").value).toMatchObject({
    result: expected.total + expected.total * 0.18,
  });
  expect(sheet.getCell("A9").value).toBe("VRF");
  expect(sheet.getCell("R9").value).toMatchObject({ result: expected.total });
  const quantities = workbook.getWorksheet("כמויות מהתוכניות");
  expect(quantities?.getCell("G2").value).toBe(expected.quantity);
  expect(quantities?.getCell("J2").value).toBe("חדר 1");
  await withRolePermissions(
    USER_ROLES.SECRETARY,
    [PERMISSIONS.PROJECTS_READ, PERMISSIONS.QUOTATIONS_READ],
    async () => {
      const viewer = await apiAs(TEST_USERS[USER_ROLES.SECRETARY]);
      expect((await viewer.send(HTTP_METHODS.GET, workbookPath)).status()).toBe(403);
    },
  );
  const duplicate = await api.send(
    HTTP_METHODS.POST,
    `/project-drive/${project.id}/architect-draft/retry`,
    { folderId: folder.id, fileIds: [sourceId] },
  );
  expect(duplicate.ok()).toBe(true);
  expect((await listQuotations(api, project.id)).items.map(item => item.id)).toEqual([quoteId]);
  expect(await readResponseRecord(await api.send(HTTP_METHODS.GET, statusPath))).toMatchObject({
    state: "ready",
    quotationId: quoteId,
  });
  const repeated = await request.post(uploadUrl.href, {
    headers: { Authorization: `Bearer ${api.session.accessToken}` },
    multipart: { files: { name: "copy-of-floor-plan.pdf", mimeType: "application/pdf", buffer } },
  });
  expect(repeated.status()).toBe(201);
  expect((await repeated.json())[0].id).not.toBe(sourceId);
  await expect
    .poll(
      async () => (await readResponseRecord(await api.send(HTTP_METHODS.GET, statusPath))).state,
      { timeout: 35000 },
    )
    .toBe("ready");
  const latest = await readResponseRecord(
    await api.send(HTTP_METHODS.GET, `/quotation/${quoteId}`),
  );
  expect(Number((latest.totals as { subtotal: string }).subtotal)).toBe(expected.total);
  expect((await listQuotations(api, project.id)).items.map(item => item.id)).toEqual([quoteId]);
  await page.reload();
  await trackQuotation(page).click();
  await architectJenny(page)
    .getByRole("link", { name: /פתיחת כתב הכמויות/ })
    .first()
    .click();
  await page.getByRole("link", { name: "פתיחת הצעת המחיר המקושרת", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/quotations/${quoteId}$`));
});

test("a revised residential plan preserves the estimator's edited draft without another quotation", async ({
  api,
  request,
}) => {
  const building = await seedBuilding(api, await seedCustomer(api));
  await provisionDrive(api, building.id);
  const contents = await readResponseRecord(await readDriveContents(api, building.id));
  const folder = readRecordRows(contents, "folders").find(entry => entry.name === "מהאדריכל");
  if (typeof folder?.id !== "string") throw new Error("Missing architect folder");
  const url = new URL(`/project-drive/${building.id}/files`, URLS.BACKEND);
  url.searchParams.set("folderId", folder.id);
  const upload = async (buffer: Buffer) => {
    const response = await request.post(url.href, {
      headers: { Authorization: `Bearer ${api.session.accessToken}` },
      multipart: { files: { name: "architect.pdf", mimeType: "application/pdf", buffer } },
    });
    expect(response.status()).toBe(HTTP_STATUS.CREATED);
    await generate(api, building.id, folder.id as string, (await response.json())[0].id);
  };
  const analysis = () =>
    api
      .send(HTTP_METHODS.GET, `/quotation/project/${building.id}/architect-analysis`)
      .then(readResponseRecord);
  await upload(residentialPlanPdf(randomUUID(), "priced"));
  await expect.poll(async () => (await analysis()).state, { timeout: 35000 }).toBe("ready");
  await noQuotes(api, building.id);
  const first = await estimateById(api, (await analysis()).estimateId);
  const approved = await approveAndReadQuote(api, first);
  const {
    items: [draft],
  } = await listQuotations(api, building.id);
  expect(draft.id).toBe(approved.id);
  const edited = await saveQuotation(api, draft.id, {
    ...quotationWrite(draft),
    internalNotes: "הערות התמחור נשמרו על ידי המהנדס",
  });
  await upload(residentialPlanPdf(randomUUID(), "priced"));
  await expect.poll(async () => (await analysis()).state, { timeout: 35000 }).toBe("ready");
  const updated = await analysis();
  expect(updated.estimateId).not.toBe(first.id);
  expect((await listQuotations(api, building.id)).items).toEqual([
    expect.objectContaining({
      id: edited.id,
      version: edited.version,
      internalNotes: edited.internalNotes,
      sections: edited.sections,
    }),
  ]);
});

for (const [scenario, question] of [
  ["missing-price", "חסר מחיר"],
  ["missing-sheet", "M-07"],
  ["low-margin", "נמוך מהיעד"],
  ["unnumbered-sheet", "לא נמצא מספר גיליון מודפס בעמוד 1"],
] as const) {
  test(`commercial ${scenario} stays unresolved in Jenny and never contributes a charge`, async ({
    api,
    page,
  }) => {
    const project = await seedStandaloneProject(api, await seedCustomer(api));
    await provisionDrive(api, project.id);
    const folder = readRecordRows(
      await readResponseRecord(await readDriveContents(api, project.id)),
      "folders",
    ).find(f => f.name === "מהאדריכל");
    if (typeof folder?.id !== "string") throw new Error("Architect folder missing");

    await page.goto(buildProjectRoute(project.id));
    await startWithJenny(page, {
      name: "floor.pdf",
      mimeType: "application/pdf",
      buffer: commercialPlanPdf(randomUUID(), scenario),
    });
    const panel = architectJenny(page);
    await expect(panel).toBeVisible();
    await expect(analysisRegion(page).getByRole("status")).toHaveText("חסר מידע בחומר האדריכל", {
      timeout: 35000,
    });
    await expect(panel.getByRole("listitem").filter({ hasText: question }).first()).toBeVisible();
    await expect(panel.getByRole("button", { name: "קריאה מחדש", exact: true })).toBeEnabled();
    await noQuotes(api, project.id);
    const status = await readResponseRecord(
      await api.send(HTTP_METHODS.GET, `/quotation/project/${project.id}/architect-analysis`),
    );
    const estimate = await estimateById(api, status.estimateId);
    expect(estimate).toMatchObject({ status: "draft", quotationId: null });
    expect((await approveEstimate(api, estimate)).status()).toBe(409);
    await noQuotes(api, project.id);
    if (scenario === "missing-price") {
      const response = await api.send(
        HTTP_METHODS.GET,
        `/quotation/project/${project.id}/architect-analysis/commercial-costing`,
      );
      expect(response.ok()).toBe(true);
      const workbook = await readImportWorkbook(await response.body());
      const measured = workbook.getWorksheet("כמויות מהתוכניות");
      expect(measured?.getCell("G2").value).toBe(2);
    }
  });
}

test("direct Drive plans generate distinct alternative drafts and respect the estimator's sheet register", async ({
  api,
  page,
}) => {
  test.setTimeout(180000);
  const project = await seedStandaloneProject(api, await seedCustomer(api));
  await ensureGenericCatalogueItem();
  await provisionDrive(api, project.id);
  const folders = readRecordRows(
    await readResponseRecord(await readDriveContents(api, project.id)),
    "folders",
  );
  const architect = folders.find(folder => folder.name === "מהאדריכל");
  if (typeof architect?.id !== "string") throw new Error("Missing architect folder");
  const file = {
    ...legacyDriveItem("mechanical options.pdf", architect.id, "application/pdf"),
    id: `qa-external-${randomUUID()}`,
  };
  await writeFile(
    join(AUTOMATION_DIRECTORIES.DATABASE, "fake-drive", file.id),
    commercialPlanPdf(randomUUID(), "alternatives"),
  );
  await registerLegacyDriveItems([file]);

  expect((await listQuotations(api, project.id)).items).toEqual([]);
  await generate(api, project.id, architect.id, file.id);
  const path = `/quotation/project/${project.id}/architect-analysis`;
  const status = async () => readResponseRecord(await api.send(HTTP_METHODS.GET, path));
  await expect
    .poll(
      async () => {
        const response = await api.send(HTTP_METHODS.GET, path);
        const data = await response.text();
        return data ? JSON.parse(data)?.state : null;
      },
      { timeout: 55000 },
    )
    .toBe("ready");
  await page.goto(buildProjectRoute(project.id) + "?tab=files");
  await trackQuotation(page).click();
  const panel = architectJenny(page);
  const optionLinks = panel.getByRole("link", { name: /פתיחת כתב הכמויות · חלופה/ });
  await expect(optionLinks).toHaveCount(2);
  await noQuotes(api, project.id);
  const edit = panel.getByRole("button", { name: "רשימת גיליונות צפויה", exact: true });
  await edit.click();
  await panel.getByPlaceholder("M-04 | 2").fill("M-04 | 2\nM-08 | 1");
  await panel.getByRole("button", { name: "שמירת הרשימה", exact: true }).click();
  await expect(panel.getByRole("listitem").filter({ hasText: "M-08" })).toBeVisible({
    timeout: 35000,
  });
  expect((await status()).state).toBe("needs_information");
  await edit.click();
  await expect(panel.getByPlaceholder("M-04 | 2")).toHaveValue("M-04 | 2\nM-08 | 1");
  await panel.getByPlaceholder("M-04 | 2").fill("M-04 | 2");
  await panel.getByRole("button", { name: "שמירת הרשימה", exact: true }).click();
  await expect(analysisRegion(page).getByRole("status")).toHaveText("כתב הכמויות מוכן לבדיקה", {
    timeout: 35000,
  });
  await noQuotes(api, project.id);
  const ids: string[] = [];
  for (const [label, total] of [
    ["חלופה א", 1800],
    ["חלופה ב", 2700],
  ] as const) {
    const href = await panel
      .getByRole("link", { name: `פתיחת כתב הכמויות · ${label}`, exact: true })
      .getAttribute("href");
    if (!href) throw new Error("Missing estimate link");
    const id = new URL(href, URLS.FRONTEND).searchParams.get("estimate");
    const estimate = await estimateById(api, id);
    expect(estimate.quotationId).toBeNull();
    const quote = await approveAndReadQuote(api, estimate);
    expect(quote.status).toBe(QUOTATION.STATUS.DRAFT);
    expect(Number((quote.totals as { subtotal: string }).subtotal)).toBe(total);
    ids.push(quote.id as string);
    expect((await listQuotations(api, project.id)).items.map(item => item.id).sort()).toEqual(
      [...ids].sort(),
    );
  }
  expect(new Set(ids).size).toBe(2);
  await rm(join(AUTOMATION_DIRECTORIES.DATABASE, "fake-drive", file.id));
  expect((await status()).state).toBe("ready");
});

test("edited saved catalogue rates determine new building and commercial drafts", async ({
  api,
  request,
}) => {
  test.setTimeout(120000);
  const installation = await savedItem(api, "IN-MC");
  const setRate = async (id: string, price: string) => {
    const response = await api.send(HTTP_METHODS.PATCH, `/catalogue-item/${id}`, { price });
    expect(response.ok()).toBe(true);
  };
  const quoted = async (type: "building" | "commercial") => {
    const customer = await seedCustomer(api);
    const project = await (type === "building" ? seedBuilding : seedStandaloneProject)(
      api,
      customer,
    );
    await provisionDrive(api, project.id);
    const folders = readRecordRows(
      await readResponseRecord(await readDriveContents(api, project.id)),
      "folders",
    );
    const folder = folders.find(f => f.name === "מהאדריכל");
    if (typeof folder?.id !== "string") throw new Error("Missing architect folder");
    const response = await request.post(
      new URL(`/project-drive/${project.id}/files?folderId=${folder.id}`, URLS.BACKEND).href,
      {
        headers: { Authorization: `Bearer ${api.session.accessToken}` },
        multipart: {
          files: {
            name: "catalogue-pricing.pdf",
            mimeType: "application/pdf",
            buffer:
              type === "building"
                ? residentialPlanPdf(randomUUID(), "saved-rate")
                : commercialPlanPdf(randomUUID(), "saved-rate"),
          },
        },
      },
    );
    expect(response.status()).toBe(HTTP_STATUS.CREATED);
    await generate(api, project.id, folder.id, (await response.json())[0].id);
    const status = async () =>
      readResponseRecord(
        await api.send(HTTP_METHODS.GET, `/quotation/project/${project.id}/architect-analysis`),
      );
    await expect.poll(async () => (await status()).state, { timeout: 35000 }).toBe("ready");
    await noQuotes(api, project.id);
    return approveAndReadQuote(api, await estimateById(api, (await status()).estimateId));
  };
  expect(Number(installation.price)).toBe(7500);
  try {
    await setRate(installation.id, "7517");
    const [building, commercial] = await Promise.all([quoted("building"), quoted("commercial")]);
    for (const [quote, quantity] of [
      [building, 3],
      [commercial, 2],
    ] as const) {
      const line = readRecordRows(readRecordRows(quote, "sections")[0], "items")[0];
      expect(line).toMatchObject({ catalogueItemId: installation.id, sku: "IN-MC" });
      expect(Number(line.quotedPrice)).toBe(7517);
      expect(Number((quote.totals as { subtotal: string }).subtotal)).toBe(quantity * 7517);
    }
  } finally {
    await setRate(installation.id, installation.price);
  }
});

const residentialDraft = async (api: TGenAirApi, page: Page, scenario: "priced" | "partial") => {
  await ensureGenericCatalogueItem();
  const building = await seedBuilding(api, await seedCustomer(api));
  await provisionDrive(api, building.id);
  const receiptId = randomUUID();
  const buffer = residentialPlanPdf(receiptId, scenario);
  await page.goto(buildProjectRoute(building.id));
  await startWithJenny(page, {
    name: "residential-plan.pdf",
    mimeType: "application/pdf",
    buffer,
  });
  const panel = architectJenny(page);
  await expect(panel).toBeVisible();
  await expect(analysisRegion(page).getByRole("status")).toHaveText(
    scenario === "priced" ? "כתב הכמויות מוכן לבדיקה" : "חסר מידע בחומר האדריכל",
    { timeout: 35000 },
  );
  const receipt = JSON.parse(await readFile(architectReceiptPath(receiptId), "utf8"));
  expect(receipt.sha256).toBe(createHash("sha256").update(buffer).digest("hex"));
  const status = await readResponseRecord(
    await api.send(HTTP_METHODS.GET, `/quotation/project/${building.id}/architect-analysis`),
  );
  expect(status.estimateId).toEqual(expect.any(String));
  await expect(panel.getByRole("link", { name: "פתיחת כתב הכמויות" })).toBeVisible();
  const boq = await readResponseRecord(
    await api.send(HTTP_METHODS.GET, `/engineering-estimates/${status.estimateId}`),
  );
  expect(boq).toMatchObject({
    projectId: building.id,
    quotationId: status.quotationId,
    status: "draft",
  });
  expect(readRecordRows(boq, "lines").length).toBeGreaterThan(0);
  await noQuotes(api, building.id);
  expect(status.quotationId).toBeNull();
  expect(boq.quotationId).toBeNull();
  return { panel, status, boq, building, lines: readRecordRows(boq, "lines") };
};

const quotedQuantity = (lines: Record<string, unknown>[], sku: string) =>
  lines.filter(line => line.sku === sku).reduce((sum, line) => sum + Number(line.quantity), 0);

const expectDraftItem = async (page: Page, description: string, quantity: number) => {
  const button = page.getByRole("button", { name: `עריכת פריט ${description}`, exact: true });
  await expect(button).toBeVisible();
  const row = page.getByRole("row").filter({ has: button });
  await expect(row.getByRole("spinbutton", { name: /^כמות/ })).toHaveValue(
    new RegExp(`^${quantity}(\\.0+)?$`),
  );
  return row;
};

test("a residential building plan becomes a catalogue-priced draft with each apartment's indoor and outdoor units", async ({
  api,
  page,
}, info) => {
  const [wall, remote, condenser] = await Promise.all(
    ["WA-12300", "RC-01", "MU-01"].map(sku => savedItem(api, sku)),
  );
  const { panel, status, boq, building, lines } = await residentialDraft(api, page, "priced");
  expect(status).toMatchObject({ state: "ready", questions: [] });
  expect(status.commercialCosting).toBe(false);
  await expect(panel.getByRole("listitem")).toHaveCount(0);

  const apartments = RESIDENTIAL_PLAN.REPEAT_COUNT;
  const expected = [
    { item: wall, quantity: 2 * apartments },
    { item: remote, quantity: 2 * apartments },
    { item: condenser, quantity: apartments },
  ];
  expect(lines).toHaveLength(expected.length);
  for (const { item, quantity } of expected) {
    const line = lines.find(entry => entry.sku === item.sku);
    expect(line).toMatchObject({ catalogueItemId: item.id });
    expect(Number(line?.quantity)).toBe(quantity);
    expect(Number(line?.unitPrice)).toBe(Number(item.price));
  }
  expect(Number(boq.subtotal)).toBeCloseTo(
    expected.reduce((sum, { item, quantity }) => sum + quantity * Number(item.price), 0),
    2,
  );

  await panel.getByRole("link", { name: "פתיחת כתב הכמויות", exact: true }).click();
  await noQuotes(api, building.id);
  await page.getByRole("button", { name: "אישור כתב הכמויות", exact: true }).click();
  await page.getByRole("link", { name: "פתיחת הצעת המחיר המקושרת", exact: true }).click();
  const {
    items: [quote],
  } = await listQuotations(api, building.id);
  await expect(page).toHaveURL(new RegExp(`/quotations/${quote.id}$`));
  await expectDraftItem(page, "מזגן עילי 12,300 BTU", 2 * apartments);
  await expectDraftItem(page, "שלט רחוק אלחוטי", 2 * apartments);
  await expectDraftItem(page, "מעבה מולטי לשני מזגנים – ציוד + התקנה", apartments);
  await page.screenshot({ path: info.outputPath("residential-priced-draft.png"), fullPage: true });
});

test("a residential plan with unidentified units still creates a partial draft with questions", async ({
  api,
  page,
}, info) => {
  const [wall, remote, condenser, branch] = await Promise.all(
    ["WA-12300", "RC-01", "EQ-LG200", "BR-01"].map(sku => savedItem(api, sku)),
  );
  const { panel, status, boq, building, lines } = await residentialDraft(api, page, "partial");
  const question = (unit: string, evidence: string) =>
    expect.stringMatching(
      new RegExp(
        `^${RESIDENTIAL_PLAN.AREA}: ${unit} לא זוהה בקטלוג עם מחיר\\. נוסף כפריט כללי במחיר 0 ויש לבחור מק״ט \\(\\[[^,]+, עמ׳ 2\\] ${evidence}\\)$`,
      ),
    );
  expect(status.state).toBe("needs_information");
  expect(status.questions).toEqual(
    expect.arrayContaining([
      question("מאייד עילי", RESIDENTIAL_PLAN.UNMODELLED_EVIDENCE),
      question(`מאייד עילי ${RESIDENTIAL_PLAN.UNKNOWN_SKU}`, "מאייד עילי XX-404 במטבח"),
    ]),
  );
  expect(status.questions).toHaveLength(2);
  const questions = panel.getByRole("listitem").filter({ hasText: "לא זוהה בקטלוג עם מחיר" });
  await expect(questions).toHaveCount(2);
  await expect(questions.filter({ hasText: RESIDENTIAL_PLAN.UNKNOWN_SKU })).toBeVisible();
  await expect(panel.getByRole("button", { name: "קריאה מחדש", exact: true })).toBeEnabled();

  const apartments = RESIDENTIAL_PLAN.REPEAT_COUNT;
  const placeholders = lines.filter(line => line.catalogueItemId === GENERIC_ITEM_ID);
  const placeholderDescriptions = [
    `מאייד עילי · ${RESIDENTIAL_PLAN.UNMODELLED_DESCRIPTION} · יש לבחור דגם`,
    `מאייד עילי ${RESIDENTIAL_PLAN.UNKNOWN_SKU} · ${RESIDENTIAL_PLAN.UNKNOWN_DESCRIPTION} · יש לבחור דגם`,
  ];
  expect(placeholders.map(line => line.description).sort()).toEqual(
    [...placeholderDescriptions].sort(),
  );
  for (const placeholder of placeholders) {
    expect(placeholder.sku).toBe("000");
    expect(Number(placeholder.quantity)).toBe(apartments);
    expect(Number(placeholder.unitPrice)).toBe(0);
  }
  const indoorUnits = quotedQuantity(lines, wall.sku) + quotedQuantity(lines, "000");
  expect(indoorUnits).toBe(4 * apartments);
  expect(quotedQuantity(lines, condenser.sku)).toBe(apartments);
  const priced = [
    { item: wall, quantity: 2 * apartments },
    { item: remote, quantity: indoorUnits },
    { item: condenser, quantity: apartments },
    { item: branch, quantity: apartments },
  ];
  for (const { item, quantity } of priced) {
    const matching = lines.filter(line => line.sku === item.sku);
    expect(matching).toEqual([expect.objectContaining({ catalogueItemId: item.id })]);
    expect(Number(matching[0].quantity)).toBe(quantity);
    expect(Number(matching[0].unitPrice)).toBe(Number(item.price));
  }
  expect(lines).toHaveLength(priced.length + placeholders.length);
  expect(Number(boq.subtotal)).toBeCloseTo(
    priced.reduce((sum, { item, quantity }) => sum + quantity * Number(item.price), 0),
    2,
  );

  expect((await approveEstimate(api, boq)).status()).toBe(409);
  await noQuotes(api, building.id);
  await page.screenshot({ path: info.outputPath("residential-partial-draft.png"), fullPage: true });
});
