import {
  seedCustomer,
  buildCustomerInput,
  seedStandaloneProject,
} from "../../src/api/seed-data.ts";

import {
  saveQuotation,
  quotationWrite,
  createQuotation,
  quotationDocument,
} from "../../src/api/quotation.api.ts";

import {
  CUSTOMER_PAYMENT_COPY,
  CUSTOMER_PAYMENT_SCHEDULE,
} from "../../src/constants/customer-payment-schedule.constant.ts";

import { randomUUID } from "node:crypto";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { HTTP_METHODS } from "../../src/constants/http.constant.ts";
import { PAYMENT_TERMS } from "../../src/constants/domain.constant.ts";
import { USER_ROLES } from "../../src/constants/user-role.constant.ts";
import { createQuotationPage } from "../../src/pages/quotation.page.ts";
import { TEST_USERS } from "../../src/constants/test-users.constant.ts";
import { PERMISSIONS } from "../../src/constants/permission.constant.ts";
import { selectMuiOption } from "../../src/pages/mui-select.component.ts";
import { withRolePermissions } from "../../src/environment/role-permissions.ts";
import { createCatalogueFixture } from "../../src/environment/quotation-fixtures.ts";
import { QUOTATION, QUOTATION_PERMISSIONS } from "../../src/constants/quotation.constant.ts";

const NOTES = "הערות פנימיות (לא יופיעו ללקוח)";
const NOTE = "הערה לתנאי התשלום (להצעה זו בלבד)";
const openDetails = async (page: Parameters<typeof createQuotationPage>[0]) => {
  await createQuotationPage(page).showDetails();
  const toggle = page.getByRole("button", { name: "פרטים נוספים", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
};
const getQuote = async (api: Parameters<typeof createQuotation>[0], id: string) =>
  quotationDocument(await api.send(HTTP_METHODS.GET, `/quotation/${id}`));

test("project-linked creation, recipient, local payments and RTL desktop/mobile persist", async ({
  page,
  api,
}, testInfo) => {
  const customer = await api.createCustomer({
    ...buildCustomerInput(),
    paymentTerms: PAYMENT_TERMS.PREPAID,
  });
  const project = await seedStandaloneProject(api, customer);
  const quote = createQuotationPage(page);
  await page.goto(`/projects/${project.id}?tab=quotations`);
  await quote.button("הצעת מחיר חדשה").click();
  await expect(page.getByText(`${project.name} · ${customer.name}`, { exact: true })).toBeVisible();
  await quote.button("יצירת הצעה").click();
  await expect(page).toHaveURL(/\/quotations\/[0-9a-f-]{36}$/i);
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  await quote.showDetails();
  await expect(quote.field("פרויקט *")).toHaveValue(project.name);
  await expect(page.getByRole("radio", { name: "תשלום מראש", exact: true })).toBeChecked();
  await expect(quote.field(NOTE)).toHaveValue("");
  await quote.fill(NOTE, "Quotation terms only");
  await openDetails(page);
  await quote.fill(NOTES, "Internal information");
  expect(
    (
      await api.send(HTTP_METHODS.PATCH, `/customer/${customer.id}`, {
        paymentTerms: null,
        paymentSchedule: CUSTOMER_PAYMENT_SCHEDULE.REPLACEMENT,
      })
    ).status(),
  ).toBe(200);
  const changedCustomer = await (
    await api.send(HTTP_METHODS.GET, `/customer/${customer.id}`)
  ).json();
  expect(changedCustomer.paymentTerms).toBeNull();
  expect(changedCustomer.paymentSchedule).toEqual(CUSTOMER_PAYMENT_SCHEDULE.REPLACEMENT);
  await page.reload();
  await expect(page.getByRole("radio", { name: "תשלום מראש", exact: true })).toBeChecked();
  await quote.showDetails();
  await expect(quote.field("פרויקט *")).toHaveValue(project.name);
  expect((await getQuote(api, id)).projectId).toBe(project.id);
  await expect(quote.field(NOTE)).toHaveValue("Quotation terms only");
  expect((await getQuote(api, id)).internalNotes).toBe("Internal information");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("heading", { name: "תנאי תשלום", level: 2, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "בדיקה ואישור", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("quotation-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(quote.field("לקוח *")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("quotation-mobile.png"), fullPage: true });
  await expect(page.getByRole("button", { name: "ייצוא PDF" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Priority|Drive/ })).toHaveCount(0);
  await page.goto(`/projects/${project.id}?tab=quotations`);
  const saved = await getQuote(api, id);
  await expect(page.getByRole("button", { name: new RegExp(saved.number) })).toBeVisible();
});

test("catalogue filters, repeated independent snapshots, section ordering and server decimal totals", async ({
  page,
  api,
}) => {
  const item = await createCatalogueFixture({ equipmentTypes: ["עילי"] });
  const hidden = await createCatalogueFixture({
    status: QUOTATION.CATALOGUE.ARCHIVED,
    sku: `${item.sku}-archived`,
  });
  const incompatible = await createCatalogueFixture({
    brand: QUOTATION.OTHER_BRAND,
    sku: `${item.sku}-other`,
  });
  const customer = await seedCustomer(api);
  const initial = await createQuotation(api, customer.id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.SINGLE, "First floor");
  await selectMuiOption(page, quote.field("סוג ציוד / לחץ"), "עילי");
  await quote.field("גודל מבוקש (BTU)").fill("24000");
  await quote.field("חיפוש פריט בקטלוג").fill(item.sku);
  await expect(page.getByRole("button").filter({ hasText: item.sku }).first()).toBeVisible();
  await expect(page.getByRole("button").filter({ hasText: hidden.sku })).toHaveCount(0);
  await expect(page.getByRole("button").filter({ hasText: incompatible.sku })).toHaveCount(0);
  await quote.add(item.sku);
  await quote.openItem(item.description);
  await quote.fill("תיאור בהצעה", "Independent snapshot");
  await quote.fill("מיקום", "Kitchen");
  await quote.add(item.sku);
  await quote.openItem(item.description);
  await expect(quote.field("תיאור בהצעה")).toHaveCount(2);
  await expect(quote.field("תיאור בהצעה").nth(1)).toHaveValue(item.description);
  await quote.fill("מיקום", "Bedroom", 1);
  await expect(quote.amount("סכום השורות")).toHaveText(/20\.02/);
  await quote.showDetails();
  await quote.fill("הנחה %", "10");
  await expect(quote.amount("מחיר כולל לפני מע״מ")).toHaveText(/18\.02/);
  await quote.fill("סכום סופי לפני מע״מ (יעד)", "15");
  await expect(quote.field("הנחה %")).toBeDisabled();
  await expect(quote.amount("מחיר כולל לפני מע״מ")).toHaveText(/15\.00/);

  const saved = await getQuote(api, initial.id);
  await expect(page.getByText(`מע״מ ${Number(saved.vatRate)}%`, { exact: true })).toBeVisible();
  expect(saved.totals.total).toBe("17.70");
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.GENERAL, "Second floor");
  await quote.button("עריכת מערכת Second floor").click();
  await quote.saved(() => quote.button("הזז למעלה").click());
  await page.reload();
  await expect(page.getByRole("button", { name: /^עריכת מערכת / }).first()).toHaveAccessibleName(
    "עריכת מערכת Second floor",
  );
  await quote.openItem("Independent snapshot");
  await quote.openItem(item.description);
  await expect(quote.field("מיקום").nth(0)).toHaveValue("Kitchen");
  await expect(quote.field("מיקום").nth(1)).toHaveValue("Bedroom");
  await expect(quote.field("תיאור בהצעה").nth(0)).toHaveValue("Independent snapshot");
  expect(
    (
      await api.send(HTTP_METHODS.PATCH, `/catalogue-item/${item.id}`, {
        status: QUOTATION.CATALOGUE.ARCHIVED,
        description: "Changed catalogue",
        price: "99",
      })
    ).status(),
  ).toBe(200);
  await page.reload();
  await quote.openItem("Independent snapshot");
  await expect(quote.field("תיאור בהצעה").nth(0)).toHaveValue("Independent snapshot");
  await expect(quote.field("מחיר ליחידה").nth(0)).toHaveValue("10.005");
  expect(
    (await getQuote(api, initial.id)).sections
      .flatMap(section => section.items)
      .find(line => line.catalogueItemId === item.id)!.quotedPrice,
  ).toBe("10.0050");
  expect((await getQuote(api, initial.id)).id).toBe(initial.id);
});

test("catalogue selection focuses the added quantity and keeps BTU paired on mobile", async ({
  page,
  api,
}) => {
  const item = await createCatalogueFixture();
  const customer = await seedCustomer(api);
  const initial = await createQuotation(api, customer.id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.SINGLE);

  await quote.field("חיפוש פריט בקטלוג").fill(item.sku);
  const result = page.getByRole("button").filter({ hasText: item.sku }).first();
  await expect(result).toBeVisible();
  await result.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(() => scrollY);
  await quote.saved(() => result.click());
  const firstQuantity = quote.field("כמות (יח׳)").first();
  await expect(firstQuantity).toBeFocused();
  await expect(firstQuantity).toBeInViewport();
  const scrollAfter = await page.evaluate(() => scrollY);
  const viewportHeight = await page.evaluate(() => innerHeight);
  expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(viewportHeight / 2);
  await quote.saved(() => firstQuantity.press("3"));
  await expect(firstQuantity).toHaveValue(/^3(?:\.0+)?$/);
  await expect(firstQuantity).toBeFocused();
  expect((await getQuote(api, initial.id)).sections[0]!.items[0]!.quantity).toBe("3.0000");

  await quote.field("חיפוש פריט בקטלוג").fill(item.sku);
  const keyboardResult = page.getByRole("button").filter({ hasText: item.sku }).first();
  await expect(keyboardResult).toBeVisible();
  await keyboardResult.focus();
  await quote.saved(() => keyboardResult.press("Enter"));
  await expect(quote.field("כמות (יח׳)").last()).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  const btuPair = page
    .getByRole("table", { name: "פריטי ההצעה", exact: true })
    .locator("bdi")
    .filter({ hasText: "24,000 BTU" })
    .first();
  await expect(btuPair).toContainText("24,000 BTU");
  await expect(btuPair).toHaveCSS("white-space", "nowrap");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("autosave keeps row focus and add-item draft while later edits persist", async ({
  page,
  api,
}) => {
  const item = await createCatalogueFixture({
    systemType: QUOTATION.SYSTEM.VRF,
    equipmentRole: QUOTATION.ROLE.INDOOR,
  });
  const customer = await seedCustomer(api);
  const initial = await createQuotation(api, customer.id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.VRF);
  await quote.add(item.sku);
  await quote.openItem(item.description);
  const row = page.locator('div[data-role="indoor"]');
  const location = row.getByLabel("מיקום", { exact: true });
  const circuit = row.getByLabel("מעגל", { exact: true });
  await expect(row.getByText("מיקום היחידה", { exact: true })).toBeVisible();
  await expect(row.getByText("מעגל", { exact: true })).toBeVisible();
  await quote.showDetails();
  await expect(page.getByText("החלפת החברה והתאמת פריטי הקטלוג", { exact: true })).toBeVisible();
  await expect(quote.field("חברת מיזוג")).toHaveCount(1);
  await quote.field("כמות להוספה").fill("3");

  const release = { resolve: () => {} };
  const saveGate = new Promise<void>(resolve => {
    release.resolve = resolve;
  });
  const routeState = { held: false };
  await page.route(`**/quotation/${initial.id}`, async route => {
    if (route.request().method() === HTTP_METHODS.PUT && !routeState.held) {
      routeState.held = true;
      await saveGate;
    }
    await route.continue();
  });
  try {
    const firstRequest = page.waitForRequest(
      request => request.method() === HTTP_METHODS.PUT && request.url().endsWith(initial.id),
    );
    const firstSave = page.waitForResponse(
      response =>
        response.request().method() === HTTP_METHODS.PUT && response.url().endsWith(initial.id),
    );
    await location.fill("Kitchen");
    await firstRequest;
    await expect.poll(() => routeState.held).toBe(true);
    await expect(location).toBeEnabled();
    await expect(location).toBeFocused();
    await expect(quote.field("כמות להוספה")).toHaveValue("3");
    await selectMuiOption(page, circuit, "B");
    await expect(circuit).toHaveText("B");
    const secondSave = page.waitForResponse(
      response =>
        response.request().method() === HTTP_METHODS.PUT &&
        response.url().endsWith(initial.id) &&
        response.request().postData()?.includes("Bedroom") === true,
    );
    await location.fill("Bedroom");
    await expect(location).toHaveValue("Bedroom");
    release.resolve();
    expect((await firstSave).status()).toBe(200);
    await expect(location).toBeFocused();
    expect((await secondSave).status()).toBe(200);
    await expect
      .poll(async () => (await getQuote(api, initial.id)).sections[0]?.items[0]?.location)
      .toBe("Bedroom");
    await expect
      .poll(async () => (await getQuote(api, initial.id)).sections[0]?.items[0]?.circuit)
      .toBe("B");
    await page.reload();
    await quote.openItem(item.description);
    await expect(location).toHaveValue("Bedroom");
    await expect(circuit).toHaveText("B");
  } finally {
    release.resolve();
  }
});

test("required warnings block approval, explicit self approval and repeated reopen/review remain durable", async ({
  page,
  api,
}, testInfo) => {
  const customer = await seedCustomer(api);
  const initial = await createQuotation(api, customer.id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  const item = await createCatalogueFixture();
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.SINGLE);
  await quote.add(item.sku);
  await quote.saved(() => quote.button("הוסף שלב תשלום").click());
  await quote.fill("אחוז מהסכום", "50");
  await quote.fill("מועד / אבן דרך", "Deposit");
  await quote.saved(() => quote.button("הוסף שלב תשלום").click());
  await quote.fill("אחוז מהסכום", "50", 1);
  await quote.fill("מועד / אבן דרך", "Delivery", 1);
  await quote.transition("סיימתי, לבדיקה");
  await expect(page.getByRole("table", { name: "פריטי ההצעה", exact: true })).toBeVisible();
  await expect(
    page
      .getByRole("table", { name: "פריטי ההצעה", exact: true })
      .getByText(item.sku, { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("quotation-review-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(quote.button("עריכה")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("quotation-review-mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(quote.button("אישור ההצעה")).toBeDisabled();
  const warnings = page.getByRole("checkbox");
  expect(await warnings.count()).toBeGreaterThan(0);
  await quote.acknowledge();
  await quote.transition("אישור ההצעה");
  await openDetails(page);
  await expect(quote.field(NOTES)).toBeDisabled();
  await page.reload();
  expect((await getQuote(api, initial.id)).approvedById).not.toBeNull();
  for (const cycle of [1, 2]) {
    await quote.returnToEditing();
    await openDetails(page);
    await expect(quote.field(NOTES)).toBeEnabled();
    await quote.fill(NOTES, `Cycle ${cycle}`);
    await quote.transition("סיימתי, לבדיקה");
    await expect(page.getByRole("table", { name: "פריטי ההצעה", exact: true })).toBeVisible();
    await expect((await getQuote(api, initial.id)).internalNotes).toBe(`Cycle ${cycle}`);
    await expect(page.getByRole("table", { name: "פריטי ההצעה", exact: true })).toBeVisible();
    await quote.acknowledge();
    await quote.transition("אישור ההצעה");
  }
  expect((await getQuote(api, initial.id)).id).toBe(initial.id);
});

test("payment stages replace fixed terms, survive reload and require confirmation before removal", async ({
  page,
  api,
}) => {
  await page.setViewportSize({ width: 1800, height: 1100 });
  const customer = await api.createCustomer({
    ...buildCustomerInput(),
    paymentTerms: PAYMENT_TERMS.PREPAID,
  });
  const initial = await createQuotation(api, customer.id);
  const item = await createCatalogueFixture();
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.SINGLE);
  await quote.add(item.sku);
  await expect(page.getByRole("radio", { name: "תשלום מראש", exact: true })).toBeChecked();
  await quote.saved(() => quote.button("הוסף שלב תשלום").click());
  await expect(page.getByRole("radio", { name: "לפי שלבי תשלום", exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: "תשלום מראש", exact: true })).not.toBeChecked();
  await quote.fill("אחוז מהסכום", "30");
  await quote.fill("מועד / אבן דרך", "Deposit");
  await quote.saved(() => quote.button("הוסף שלב תשלום").click());
  await quote.fill("אחוז מהסכום", "70", 1);
  await quote.fill("מועד / אבן דרך", "Delivery", 1);
  expect((await getQuote(api, initial.id)).paymentTerms).toBeNull();
  expect((await getQuote(api, initial.id)).paymentSchedule).toEqual([
    { percent: "30", text: "Deposit" },
    { percent: "70", text: "Delivery" },
  ]);
  await page.reload();
  await expect(page.getByRole("radio", { name: "לפי שלבי תשלום", exact: true })).toBeChecked();
  await expect(quote.field("מועד / אבן דרך").nth(0)).toHaveValue("Deposit");
  await expect(quote.field("מועד / אבן דרך").nth(1)).toHaveValue("Delivery");
  await quote.transition("סיימתי, לבדיקה");
  const terms = page.getByRole("region", { name: "מסמך ההצעה" });
  await expect(terms.getByRole("heading", { name: "תנאי תשלום", exact: true })).toBeVisible();
  for (const stage of [/30(?:\.0+)?% — Deposit/, /70(?:\.0+)?% — Delivery/]) {
    await expect(terms.getByRole("listitem").filter({ hasText: stage })).toBeVisible();
  }
  await quote.button("עריכה").click();
  await page.getByRole("radio", { name: "תשלום מראש", exact: true }).click();
  await expect(quote.button("מחק שלבים ובחר תנאים")).toBeVisible();
  await quote.button("ביטול").click();
  await expect(page.getByRole("radio", { name: "לפי שלבי תשלום", exact: true })).toBeChecked();
  expect((await getQuote(api, initial.id)).paymentSchedule).toHaveLength(2);
  await page.getByRole("radio", { name: "תשלום מראש", exact: true }).click();
  await quote.saved(() => quote.button("מחק שלבים ובחר תנאים").click());
  await expect(page.getByRole("radio", { name: "תשלום מראש", exact: true })).toBeChecked();
  expect((await getQuote(api, initial.id)).paymentSchedule).toEqual([]);
  await page.reload();
  await expect(page.getByRole("radio", { name: "תשלום מראש", exact: true })).toBeChecked();
  await expect(quote.field("מועד / אבן דרך")).toHaveCount(0);
});

test("legacy conflicting payment data is flagged in editor and review and cannot be approved", async ({
  page,
  api,
}) => {
  const item = await createCatalogueFixture();
  const initial = await createQuotation(api, (await seedCustomer(api)).id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.SINGLE);
  await quote.add(item.sku);
  const current = await getQuote(api, initial.id);
  await saveQuotation(api, initial.id, {
    ...quotationWrite(current),
    paymentTerms: PAYMENT_TERMS.PREPAID,
    paymentSchedule: [
      { percent: "30", text: "Deposit" },
      { percent: "70", text: "Delivery" },
    ],
  });
  await page.reload();
  await expect(
    page.getByRole("alert").filter({ hasText: CUSTOMER_PAYMENT_COPY.CONFLICT }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: "תשלום מראש", exact: true })).not.toBeChecked();
  await expect(page.getByRole("radio", { name: "לפי שלבי תשלום", exact: true })).not.toBeChecked();
  await quote.transition("סיימתי, לבדיקה");
  await expect(page.getByText(/יש לבחור בין תנאי תשלום קבועים לשלבי תשלום/)).toBeVisible();
  await quote.acknowledge();
  const approval = page.waitForResponse(
    response =>
      response.url().endsWith("/review") && response.request().method() === HTTP_METHODS.POST,
  );
  await quote.button("אישור ההצעה").click();
  expect((await approval).status()).toBe(400);
  expect((await getQuote(api, initial.id)).status).toBe(QUOTATION.STATUS.REVIEW);
});

test("incomplete payment stages show guidance and remain unapprovable after acknowledgement", async ({
  page,
  api,
}) => {
  const item = await createCatalogueFixture();
  const initial = await createQuotation(api, (await seedCustomer(api)).id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.SINGLE);
  await quote.add(item.sku);
  await quote.saved(() => quote.button("הוסף שלב תשלום").click());
  await quote.fill("אחוז מהסכום", "30");
  await quote.fill("מועד / אבן דרך", "Deposit");
  await expect(page.getByText(CUSTOMER_PAYMENT_COPY.INVALID, { exact: true })).toBeVisible();
  await quote.transition("סיימתי, לבדיקה");
  await quote.acknowledge();
  const approval = page.waitForResponse(
    response =>
      response.url().endsWith("/review") && response.request().method() === HTTP_METHODS.POST,
  );
  await quote.button("אישור ההצעה").click();
  expect((await approval).status()).toBe(400);
  expect((await getQuote(api, initial.id)).status).toBe(QUOTATION.STATUS.REVIEW);
});

test("transport failure keeps unsaved edit, retry persists; actual version conflict reloads server value", async ({
  page,
  api,
}) => {
  const customer = await seedCustomer(api);
  const initial = await createQuotation(api, customer.id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await page.route(`**/quotation/${initial.id}`, async route => {
    if (route.request().method() === HTTP_METHODS.PUT) {
      await route.abort("connectionfailed");
      return;
    }

    await route.continue();
  });
  await openDetails(page);
  await quote.field(NOTES).fill("Retained after network error");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("alert").locator('[dir="rtl"]')).toHaveCSS("direction", "rtl");
  await expect(quote.field(NOTES)).toHaveValue("Retained after network error");
  await expect(quote.button("סיימתי, לבדיקה")).toBeDisabled();
  expect((await getQuote(api, initial.id)).internalNotes).toBe("");
  await page.unroute(`**/quotation/${initial.id}`);
  await quote.saved(() => quote.button("נסה לשמור שוב").click());
  expect((await getQuote(api, initial.id)).internalNotes).toBe("Retained after network error");
  const current = await getQuote(api, initial.id);
  await saveQuotation(api, initial.id, {
    ...quotationWrite(current),
    internalNotes: "Other editor saved",
  });
  const conflict = page.waitForResponse(
    r => r.request().method() === HTTP_METHODS.PUT && r.url().endsWith(initial.id),
  );
  await quote.field(NOTES).fill("Stale editor edit");
  expect((await conflict).status()).toBe(409);
  await expect(page.getByRole("alert")).toBeVisible();
  await quote.button("טען גרסה מהשרת").click();
  await expect(quote.field(NOTES)).toHaveValue("Other editor saved");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("read-only role sees saved quotation without creation, mutation or approval controls", async ({
  api,
  openPageAs,
}) => {
  const customer = await seedCustomer(api);
  const initial = await createQuotation(api, customer.id);
  await withRolePermissions(
    USER_ROLES.ENGINEER,
    [QUOTATION_PERMISSIONS.READ, PERMISSIONS.CUSTOMERS_READ, PERMISSIONS.PROJECTS_READ],
    async () => {
      const page = await openPageAs(TEST_USERS[USER_ROLES.ENGINEER]);
      const quote = createQuotationPage(page);
      await page.goto(`/projects/${initial.projectId}?tab=quotations`);
      await expect(page.getByRole("button", { name: new RegExp(initial.number) })).toBeVisible();
      await expect(quote.button("הצעת מחיר חדשה")).toHaveCount(0);
      await quote.goto(initial.id);
      await openDetails(page);
      await expect(quote.field(NOTES)).toBeDisabled();
      await expect(quote.button("סיימתי, לבדיקה")).toHaveCount(0);
      await expect(quote.button("הוסף שלב תשלום")).toHaveCount(0);
      await expect(quote.button("+ הוספת מערכת")).toHaveCount(0);
      await expect(quote.button("חברות")).toHaveCount(0);
      await expect(page.getByRole("table", { name: "פריטי ההצעה", exact: true })).toBeVisible();
      expect((await getQuote(api, initial.id)).version).toBe(initial.version);
    },
  );
});

test("private usage ranks genuine selections while capacity filters remain authoritative in browser", async ({
  page,
  api,
  openPageAs,
}) => {
  const prefix = `QA-browser-${randomUUID()}`;
  const close = await createCatalogueFixture({ sku: `${prefix}-a`, capacityBtu: 24000 });
  const far = await createCatalogueFixture({ sku: `${prefix}-z`, capacityBtu: 48000 });
  const customer = await seedCustomer(api);
  const initial = await createQuotation(api, customer.id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.SINGLE);
  await quote.add(far.sku);
  await quote.field("חיפוש פריט בקטלוג").fill(prefix);
  const results = page.getByRole("button").filter({ hasText: prefix });
  // Only search results, rather than headings containing selected line snapshots.
  await expect(results.first()).toContainText(far.sku);
  await quote.field("גודל מבוקש (BTU)").fill("24000");
  await expect(results.first()).toContainText(close.sku);
  await withRolePermissions(
    USER_ROLES.ENGINEER,
    [
      QUOTATION_PERMISSIONS.READ,
      QUOTATION_PERMISSIONS.UPDATE,
      PERMISSIONS.CUSTOMERS_READ,
      PERMISSIONS.PROJECTS_READ,
    ],
    async () => {
      const other = await openPageAs(TEST_USERS[USER_ROLES.ENGINEER]);
      const otherQuote = createQuotationPage(other);
      await otherQuote.goto(initial.id);
      await otherQuote.button("+ הוסף פריט מהקטלוג").click();
      await otherQuote.field("חיפוש פריט בקטלוג").fill(prefix);
      await expect(other.getByRole("button").filter({ hasText: prefix }).first()).toContainText(
        close.sku,
      );
    },
  );
  await quote.field("חיפוש פריט בקטלוג").fill(`${prefix}-missing`);
  await expect(page.getByText("לא נמצא פריט קטלוג מתאים. לא נוספה שורה.")).toBeVisible();
  expect((await getQuote(api, initial.id)).sections[0]!.items).toHaveLength(1);
});

test("VRF circuits, included controls, linked accessory quantities and removal survive reload", async ({
  page,
  api,
}) => {
  const indoor = await createCatalogueFixture({
    systemType: QUOTATION.SYSTEM.VRF,
    equipmentRole: QUOTATION.ROLE.INDOOR,
    includesRemote: true,
  });
  const control = await createCatalogueFixture({
    description: "QA thermostat",
    systemType: QUOTATION.SYSTEM.VRF,
    equipmentRole: QUOTATION.ROLE.CONTROL,
    capacityBtu: null,
  });
  const customer = await seedCustomer(api);
  const initial = await createQuotation(api, customer.id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.VRF);
  await quote.add(indoor.sku);
  await quote.openItem(indoor.description);
  await expect(page.getByText("כולל שלט במחיר היחידה")).toBeVisible();
  await quote.fill("מיקום", "Main hall");
  await quote.fill("כמות (יח׳)", "2");
  await quote.select("מעגל", "B");
  const remote = await createCatalogueFixture({
    description: "שלט QA included",
    systemType: QUOTATION.SYSTEM.VRF,
    equipmentRole: QUOTATION.ROLE.CONTROL,
    capacityBtu: null,
  });
  await selectMuiOption(page, quote.field("סוג פריט"), "control");
  await quote.add(remote.sku);
  await quote.openItem(remote.description);
  const remoteQuote = await getQuote(api, initial.id);
  const indoorId = remoteQuote.sections[0]!.items[0]!.id;
  await quote.field("בקר עבור יחידה").click();
  await expect(page.getByRole("option")).toHaveCount(1);
  await expect(page.locator(`[role="option"][data-value="${indoorId}"]`)).toHaveCount(0);
  await page.keyboard.press("Escape");
  const forged = quotationWrite(remoteQuote);
  forged.sections[0]!.items[1]!.parentItemId = indoorId;
  expect((await api.send(HTTP_METHODS.PUT, `/quotation/${initial.id}`, forged)).status()).toBe(400);
  await quote.saved(() => quote.button("הסר שורה").nth(1).click());
  await selectMuiOption(page, quote.field("סוג פריט"), QUOTATION.ROLE.CONTROL);
  await quote.add(control.sku);
  await quote.openItem(control.description);
  const saved = await getQuote(api, initial.id);
  const parent = saved.sections[0]!.items[0]!;
  await quote.select("בקר עבור יחידה", parent.id);
  await expect(quote.field("כמות (יח׳)")).toHaveCount(1);
  await expect(page.getByText(/2 יח׳ ·/)).toBeVisible();
  expect((await getQuote(api, initial.id)).sections[0]!.items[1]!.quantity).toBe("2.0000");
  await page.reload();
  await quote.openItem(indoor.description);
  await quote.openItem(control.description);
  await expect(quote.field("מעגל")).toHaveText("B");
  await expect(quote.field("בקר עבור יחידה")).toHaveText("Main hall");
  await quote.saved(() => quote.button("הסר שורה").nth(0).click());
  await expect(quote.field("תיאור בהצעה")).toHaveCount(0);
  expect((await getQuote(api, initial.id)).sections[0]!.items).toHaveLength(0);
});

test("missing quotation read grant hides project quotations and denies the direct editor", async ({
  api,
  openPageAs,
}) => {
  const initial = await createQuotation(api, (await seedCustomer(api)).id);
  await withRolePermissions(USER_ROLES.ENGINEER, [PERMISSIONS.PROJECTS_READ], async () => {
    const page = await openPageAs(TEST_USERS[USER_ROLES.ENGINEER]);
    await page.goto(`/projects/${initial.projectId}?tab=quotations`);
    await expect(page.getByRole("tab", { name: "אנשי קשר וצוות", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "הצעות מחיר", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: new RegExp(initial.number) })).toHaveCount(0);
    await page.goto(`/quotations/${initial.id}`);
    await expect(page.getByRole("heading", { name: initial.number })).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: NOTES, exact: true })).toHaveCount(0);
    await expect(page.getByText("אין הרשאה לפעולה זו", { exact: true })).toBeVisible();
  });
});

test("brand replacement confirms, preserves placement and quantities, missing match keeps original", async ({
  page,
  api,
}) => {
  const original = await createCatalogueFixture({ capacityBtu: 98765, equipmentTypes: ["עילי"] });
  const replacement = await createCatalogueFixture({
    brand: QUOTATION.OTHER_BRAND,
    equipmentTypes: ["עילי"],
    capacityBtu: 98765,
  });
  const initial = await createQuotation(api, (await seedCustomer(api)).id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.SINGLE);
  await quote.add(original.sku);
  await quote.openItem(original.description);
  await quote.showDetails();
  await quote.fill("מיקום", "Roof office");
  await quote.fill("כמות (יח׳)", "3");
  const before = await getQuote(api, initial.id);
  await selectMuiOption(page, quote.field("חברת מיזוג"), QUOTATION.OTHER_BRAND);
  await expect(quote.button("החלף לפריטים תואמים")).toBeVisible();
  expect((await getQuote(api, initial.id)).brand).toBe(QUOTATION.BRAND);
  await quote.button("ביטול").click();
  await expect(quote.field("חברת מיזוג")).toHaveText(QUOTATION.BRAND);
  await selectMuiOption(page, quote.field("חברת מיזוג"), QUOTATION.OTHER_BRAND);
  await quote.saved(() => quote.button("החלף לפריטים תואמים").click());
  const changed = await getQuote(api, initial.id);
  expect(changed.sections[0]!.items[0]!.catalogueItemId).toBe(replacement.id);
  expect(changed.sections[0]!.items[0]!.id).toBe(before.sections[0]!.items[0]!.id);
  await quote.openItem(replacement.description);
  await expect(quote.field("מיקום")).toHaveValue("Roof office");
  await expect(quote.field("כמות (יח׳)")).toHaveValue("3");
  expect(changed.sections[0]!.items[0]!.quantity).toBe("3.0000");
  await selectMuiOption(page, quote.field("חברת מיזוג"), "טושיבה");
  await quote.button("החלף לפריטים תואמים").click();
  await expect(page.getByRole("alert")).toContainText("ההצעה לא שונתה");
  await expect(quote.field("חברת מיזוג")).toHaveText(QUOTATION.OTHER_BRAND);
  expect((await getQuote(api, initial.id)).version).toBe(changed.version);
  await page.reload();
  await quote.showDetails();
  await expect(quote.field("חברת מיזוג")).toHaveText(QUOTATION.OTHER_BRAND);
  await quote.openItem(replacement.description);
  await expect(quote.field("מיקום")).toHaveValue("Roof office");
});

test("pre-add placement and quantities persist while decimal focus edits retain exact snapshots and payment chips save", async ({
  page,
  api,
}) => {
  const item = await createCatalogueFixture({
    systemType: QUOTATION.SYSTEM.VRF,
    equipmentRole: QUOTATION.ROLE.INDOOR,
  });
  const customer = await api.createCustomer({
    ...buildCustomerInput(),
    paymentTerms: PAYMENT_TERMS.PREPAID,
  });
  const initial = await createQuotation(api, customer.id);
  const quote = createQuotationPage(page);
  await quote.goto(initial.id);
  await quote.addSystem(QUOTATION.BRAND, QUOTATION.SYSTEM.VRF);
  await quote.field("כמות להוספה").fill("2");
  await quote.field("מיקום להוספה").fill("QA new room");
  await selectMuiOption(page, quote.field("מעגל להוספה"), "B");
  await quote.add(item.sku);
  const addedDocument = await getQuote(api, initial.id);
  const added = addedDocument.sections[0]!.items[0]!;
  expect(added).toMatchObject({
    quantity: "2.0000",
    location: "QA new room",
    circuit: "B",
    quotedPrice: "10.0050",
  });
  await expect(quote.field("מחיר ליחידה")).toHaveValue("10.005");
  await quote.field("מחיר ליחידה").focus();
  await expect(quote.field("מחיר ליחידה")).toHaveValue("10.005");
  await openDetails(page);
  await quote.field(NOTES).focus();
  await expect(quote.field("מחיר ליחידה")).toHaveValue("10.005");
  expect((await getQuote(api, initial.id)).version).toBe(addedDocument.version);
  await quote.fill("מחיר ליחידה", "8.1250");
  await quote.fill("כמות (יח׳)", "3");
  await quote.showDetails();
  await quote.fill("הנחה %", "10");
  const saved = await getQuote(api, initial.id);
  expect(saved.discountPercent).toBe("10.0000");
  expect(saved.sections[0]!.items[0]!).toMatchObject({ quantity: "3.0000", quotedPrice: "8.1250" });
  await quote.saved(() => page.getByRole("radio", { name: "אחר", exact: true }).click());
  await quote.fill(NOTE, "Quotation chip terms");
  await page.reload();
  await expect(page.getByRole("radio", { name: "אחר", exact: true })).toBeChecked();
  await expect(quote.field(NOTE)).toHaveValue("Quotation chip terms");
  await expect(quote.field("מחיר ליחידה")).toHaveValue("8.125");
  await expect(quote.field("כמות (יח׳)")).toHaveValue("3");
  expect(
    (await (await api.send(HTTP_METHODS.GET, `/customer/${customer.id}`)).json()).paymentTerms,
  ).toBe(PAYMENT_TERMS.PREPAID);
});
