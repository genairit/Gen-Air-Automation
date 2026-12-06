import ExcelJS from "exceljs";
import type { Page } from "@playwright/test";
import { isRecord } from "../../src/utilities/guard.utility.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { buildTextPdf } from "../../src/environment/jenny-drive-fixture.ts";
import { seedCustomer, seedStandaloneProject } from "../../src/api/seed-data.ts";
import { BOQ_IMPORT_FIXTURE } from "../../src/environment/fake-boq-responses.ts";
import { HTTP_METHODS, HTTP_STATUS } from "../../src/constants/http.constant.ts";
import { createCatalogueFixture } from "../../src/environment/quotation-fixtures.ts";

const ESTIMATES = "/engineering-estimates";
const APPROVE = "אישור כתב הכמויות";

const openUpload = async (page: Page, projectId: string) => {
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("tab", { name: "קבצים", exact: true }).click();
  await page.getByRole("button", { name: "כתב כמויות עם ג׳ני", exact: true }).click();
  return page
    .getByRole("dialog", { name: "ג׳ני", exact: true })
    .locator('input[type="file"][accept=".xlsx,.pdf"]');
};

const workbook = async () => {
  const file = new ExcelJS.Workbook();
  const sheet = file.addWorksheet(BOQ_IMPORT_FIXTURE.SHEET);
  sheet.addRow(["תיאור", "יחידה", "כמות", "מחיר יחידה"]);
  sheet.addRow([BOQ_IMPORT_FIXTURE.ITEM, BOQ_IMPORT_FIXTURE.UNIT, 12, 100]);
  sheet.addRow(["סה״כ", null, null, 1200]);
  return Buffer.from(await file.xlsx.writeBuffer());
};

const readEstimateResponse = async (
  response: { status: () => number; json: () => Promise<unknown> },
  status: number,
) => {
  expect(response.status()).toBe(status);
  const estimate = await response.json();
  if (
    !isRecord(estimate) ||
    typeof estimate.id !== "string" ||
    typeof estimate.version !== "number"
  ) {
    throw new Error("Expected a saved estimate with an ID and version");
  }
  return {
    ...estimate,
    id: estimate.id,
    version: estimate.version,
    quotationId: estimate.quotationId,
  };
};

test("Jenny imports independent Excel and PDF bills and creates only one quotation after matching", async ({
  api,
  page,
}) => {
  const customer = await seedCustomer(api);
  const project = await seedStandaloneProject(api, customer);
  const item = await createCatalogueFixture({
    price: "120.0000",
    description: "מפזר אוויר מהקטלוג",
  });
  const existing = await readEstimateResponse(
    await api.send(HTTP_METHODS.POST, ESTIMATES, { name: "טיוטה קיימת", projectId: project.id }),
    HTTP_STATUS.CREATED,
  );

  const input = await openUpload(page, project.id);
  const scannedImport = page.waitForResponse(
    response =>
      response.request().method() === HTTP_METHODS.POST &&
      response.url().includes(`${ESTIMATES}/import/${project.id}/`),
  );
  await input.setInputFiles({
    name: "scan.pdf",
    mimeType: "application/pdf",
    buffer: buildTextPdf([" "]),
  });
  expect((await scannedImport).status()).toBe(HTTP_STATUS.BAD_REQUEST);
  await expect(page.getByText("יש להעלות PDF עם טקסט ניתן לבחירה בכל עמוד")).toBeVisible();

  const imported = page.waitForResponse(
    response =>
      response.request().method() === "POST" &&
      response.url().includes(`${ESTIMATES}/import/${project.id}/`),
  );
  await input.setInputFiles({
    name: "fixture.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: await workbook(),
  });
  const excel = await readEstimateResponse(await imported, HTTP_STATUS.CREATED);
  expect(excel).toMatchObject({
    projectId: project.id,
    quotationId: null,
    importedRows: [
      {
        description: BOQ_IMPORT_FIXTURE.ITEM,
        quantity: "12",
        filePrice: "100",
        catalogueItemId: null,
      },
    ],
  });
  const approve = page.getByRole("button", { name: APPROVE, exact: true });
  await expect(approve).toBeDisabled();
  await expect(page.getByText(BOQ_IMPORT_FIXTURE.ITEM, { exact: true })).toBeVisible();
  const rejected = await api.send(HTTP_METHODS.POST, `${ESTIMATES}/${excel.id}/approve`, {
    version: excel.version,
  });
  expect(rejected.status()).toBe(HTTP_STATUS.BAD_REQUEST);
  await page.getByRole("button", { name: "התאמת פריט", exact: true }).click();
  await page.getByRole("combobox", { name: "פריט קטלוג", exact: true }).click();
  await page.locator('input[aria-label="פריט קטלוג"]').fill(item.sku);
  await page.getByRole("option", { name: `${item.sku} · ${item.description}` }).click();
  await page.getByRole("button", { name: "שמירת שורה" }).click();
  await expect(approve).toBeEnabled();
  await expect(page.getByText(/מחיר יחידה בקובץ.*100/)).toBeVisible();
  await expect(page.getByText(/מחיר יחידה בקטלוג.*120.*1,440/)).toBeVisible();

  const pdfInput = await openUpload(page, project.id);
  const pdfImported = page.waitForResponse(
    response =>
      response.request().method() === "POST" &&
      response.url().includes(`${ESTIMATES}/import/${project.id}/`),
  );
  await pdfInput.setInputFiles({
    name: "fixture.pdf",
    mimeType: "application/pdf",
    buffer: buildTextPdf([BOQ_IMPORT_FIXTURE.PDF_LINE]),
  });
  const pdf = await readEstimateResponse(await pdfImported, HTTP_STATUS.CREATED);
  expect(pdf.id).not.toBe(excel.id);
  expect(pdf).toMatchObject({ projectId: project.id, quotationId: null });

  const noQuotes = await api.send(HTTP_METHODS.GET, `/quotation/project/${project.id}`);
  expect(noQuotes.status()).toBe(HTTP_STATUS.OK);
  expect(await noQuotes.json()).toMatchObject({ items: [] });

  await page.goto(`/projects/${project.id}?tab=estimates`);
  await expect(page.getByRole("button", { name: /טיוטה קיימת/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /fixture\.pdf/ })).toBeVisible();
  await page.getByRole("button", { name: /fixture\.xlsx/ }).press("Enter");
  await expect(approve).toBeEnabled();
  const approval = page.waitForResponse(response =>
    response.url().endsWith(`${ESTIMATES}/${excel.id}/approve`),
  );
  await approve.click();
  const approved = await readEstimateResponse(await approval, HTTP_STATUS.OK);
  expect(approved).toMatchObject({
    status: "approved",
    quotationId: expect.any(String),
    subtotal: "1440.00",
  });
  await expect(
    page.getByRole("link", { name: "פתיחת הצעת המחיר המקושרת", exact: true }),
  ).toBeVisible();
  const repeated = await readEstimateResponse(
    await api.send(HTTP_METHODS.POST, `${ESTIMATES}/${excel.id}/approve`, {
      version: approved.version,
    }),
    HTTP_STATUS.OK,
  );
  expect(repeated).toMatchObject({ quotationId: approved.quotationId });
  const before = await readEstimateResponse(
    await api.send(HTTP_METHODS.GET, `${ESTIMATES}/${existing.id}`),
    HTTP_STATUS.OK,
  );
  expect(before).toMatchObject({
    version: existing.version,
    name: "טיוטה קיימת",
    quotationId: null,
  });
  const list = await api.send(HTTP_METHODS.GET, `/quotation/project/${project.id}`);
  expect(list.status()).toBe(HTTP_STATUS.OK);
  expect(await list.json()).toMatchObject({
    items: [{ id: approved.quotationId, status: "draft" }],
  });
  const quotation = await api.send(HTTP_METHODS.GET, `/quotation/${approved.quotationId}`);
  expect(quotation.status()).toBe(HTTP_STATUS.OK);
  expect(await quotation.json()).toMatchObject({ customerId: customer.id });
});
