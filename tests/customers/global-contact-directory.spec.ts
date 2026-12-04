import {
  seedCustomer,
  seedBuilding,
  seedApartment,
  buildStandaloneProjectInput,
} from "../../src/api/seed-data.ts";

import {
  buildProjectRoute,
  buildCustomerRoute,
  buildApartmentRoute,
} from "../../src/utilities/route.utility.ts";

import { randomUUID } from "node:crypto";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { USER_ROLES } from "../../src/constants/user-role.constant.ts";
import { TEST_USERS } from "../../src/constants/test-users.constant.ts";
import { PERMISSIONS } from "../../src/constants/permission.constant.ts";
import { seedRoleContact } from "../../src/api/project-contact-roles.api.ts";
import { withRolePermissions } from "../../src/environment/role-permissions.ts";
import { setLegacyContactOwner } from "../../src/environment/customer-own-details-fixtures.ts";

test("global contact manager creates, edits and finds a shared contact with working usage links", async ({
  api,
  page,
}) => {
  const identifier = randomUUID().slice(0, 8);
  const name = `איש קשר ${identifier}`;
  const editedName = `איש קשר מעודכן ${identifier}`;
  const role = `תכנון ${identifier}`;
  const email = `director-${identifier}@example.test`;
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "אנשי קשר", exact: true }).click();
  await expect(page).toHaveURL("/contacts");
  await page.getByRole("button", { name: "איש קשר חדש", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "איש קשר חדש", exact: true });
  await expect(editor.getByRole("button", { name: "שמירה" })).toBeDisabled();
  await editor.getByRole("textbox", { name: /^שם/ }).fill(name);
  await editor.getByRole("textbox", { name: "תפקיד" }).fill(role);
  await editor.getByRole("textbox", { name: "דוא״ל" }).fill(email);
  await editor.getByRole("textbox", { name: "טלפון" }).fill("0501234567");
  const saved = page.waitForResponse(
    r =>
      new URL(r.url()).pathname.endsWith("/contact-directory") && r.request().method() === "POST",
  );
  await editor.getByRole("button", { name: "שמירה" }).click();
  const response = await saved;
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  await expect(editor).toBeHidden();
  const search = page.getByRole("searchbox", { name: "חיפוש אנשי קשר" });
  await search.fill(name);
  await page.getByRole("button", { name: `עריכת ${name}`, exact: true }).click();
  const edit = page.getByRole("dialog", { name: "עריכת איש קשר", exact: true });
  await edit.getByRole("textbox", { name: /^שם/ }).fill(editedName);
  await edit.getByRole("button", { name: "שמירה" }).click();
  await expect(edit).toBeHidden();
  const customer = await seedCustomer(api);
  const building = await seedBuilding(api, customer);
  const apartment = await seedApartment(api, building);
  await setLegacyContactOwner(id, customer.id);
  for (const project of [building, apartment]) {
    expect(
      (
        await api.send("POST", `/project/${project.id}/contacts`, { contactId: id, role: "תכנון" })
      ).ok(),
    ).toBe(true);
  }
  const shortName = `קשר קצר ${identifier}`;
  const shortContact = await api.send("POST", "/contact-directory", { name: shortName, role });
  expect(shortContact.ok()).toBe(true);
  const shortProject = await api.createProject({
    ...(await buildStandaloneProjectInput(api, customer)),
    name: identifier,
  });
  const shortLink = await api.send("POST", `/project/${shortProject.id}/contacts`, {
    contactId: (await shortContact.json()).id,
    role,
  });
  expect(shortLink.ok()).toBe(true);
  await page.reload();
  for (const term of [editedName, email, role]) {
    await search.fill(term);
    await expect(page.getByText(editedName, { exact: true })).toBeVisible();
  }
  const row = page.getByRole("row").filter({ hasText: editedName });
  const shortRow = page.getByRole("row").filter({ hasText: shortName });
  await expect(shortRow.getByRole("link", { name: shortProject.name })).toHaveAttribute(
    "href",
    buildProjectRoute(shortProject.id),
  );
  const shortHeight = await shortRow.evaluate(el => el.getBoundingClientRect().height);
  expect(await row.evaluate(el => el.getBoundingClientRect().height)).toBeCloseTo(shortHeight, 0);
  await expect(page.getByRole("button", { name: `מחיקת ${editedName}`, exact: true })).toHaveCount(
    0,
  );
  const inUse = await api.send("DELETE", `/contact-directory/${id}`);
  expect(inUse.status()).toBe(409);
  const summary = row.getByRole("button", { name: new RegExp(customer.name) });
  await expect(summary).toHaveCSS("text-overflow", "ellipsis");
  await expect(summary).toHaveCSS("white-space", "nowrap");
  expect(await summary.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  const tooltip = page.getByRole("tooltip");
  await summary.hover();
  for (const item of [customer, building, apartment])
    await expect(tooltip).toContainText(item.name);
  await search.hover();
  await expect(tooltip).toBeHidden();
  await summary.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(summary).toBeFocused();
  await expect(tooltip).toContainText(apartment.name);
  await summary.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveCount(3);
  await expect(menu.getByRole("menuitem", { name: customer.name, exact: true })).toHaveAttribute(
    "href",
    buildCustomerRoute(customer.id),
  );
  await expect(menu.getByRole("menuitem", { name: building.name, exact: true })).toHaveAttribute(
    "href",
    buildProjectRoute(building.id),
  );
  const apartmentLink = menu.getByRole("menuitem", { name: apartment.name, exact: true });
  const apartmentPath = buildApartmentRoute(building.id, apartment.id);
  await expect(apartmentLink).toHaveAttribute("href", apartmentPath);
  await apartmentLink.click();
  await expect(page).toHaveURL(apartmentPath);
});

test("project readers can find contacts while customer usage and editing follow their permissions", async ({
  api,
  apiAs,
  openPageAs,
}) => {
  const customer = await seedCustomer(api);
  const contact = await seedRoleContact(api);
  await setLegacyContactOwner(contact.id, customer.id);
  const role = USER_ROLES.FINANCE;
  await withRolePermissions(role, [PERMISSIONS.PROJECTS_READ], async () => {
    const actor = TEST_USERS[role];
    const reader = await apiAs(actor);
    const result = await reader.send(
      "GET",
      `/contact-directory/page?search=${encodeURIComponent(contact.name)}`,
    );
    expect(result.ok()).toBe(true);
    expect((await result.json()).items).toEqual([
      expect.objectContaining({ id: contact.id, customer: null, customerId: null }),
    ]);
    expect(
      (await reader.send("PATCH", `/contact-directory/${contact.id}`, { role: "עדכון" })).status(),
    ).toBe(403);
    const page = await openPageAs(actor);
    await page.goto("/contacts");
    await page.getByRole("searchbox", { name: "חיפוש אנשי קשר" }).fill(contact.name);
    await expect(page.getByText(contact.name, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "איש קשר חדש", exact: true })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: `עריכת ${contact.name}`, exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("link", { name: customer.name, exact: true })).toHaveCount(0);
  });
});

test("a manager cancels and confirms removal of an unused contact", async ({ api, page }) => {
  const unused = await seedRoleContact(api);
  await page.goto("/contacts");
  await page.getByRole("searchbox", { name: "חיפוש אנשי קשר" }).fill(unused.name);
  const remove = page.getByRole("button", { name: `מחיקת ${unused.name}`, exact: true });
  await remove.click();
  const dialog = page.getByRole("dialog", { name: `למחוק את ${unused.name}?`, exact: true });
  await dialog.getByRole("button", { name: "ביטול", exact: true }).click();
  await expect(remove).toBeVisible();
  await remove.click();
  await dialog.getByRole("button", { name: "מחיקה", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("לא נמצאו אנשי קשר בחיפוש", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("searchbox", { name: "חיפוש אנשי קשר" }).fill(unused.name);
  await expect(remove).toHaveCount(0);
  await expect(page.getByText("לא נמצאו אנשי קשר בחיפוש", { exact: true })).toBeVisible();
});

test("contact search retains shared contacts with the same name across page boundaries", async ({
  api,
}) => {
  const name = `ריכוז קשר ${randomUUID().slice(0, 8)}`;
  const expected = [];
  for (let i = 0; i < 52; i++) {
    const response = await api.send("POST", "/contact-directory", { name, role: `תפקיד ${i}` });
    expect(response.ok()).toBe(true);
    expected.push((await response.json()).id as string);
  }
  const endpoint = `/contact-directory/page?search=${encodeURIComponent(name)}`;
  const read = async (path: string) => {
    const response = await api.send("GET", path);
    expect(response.ok()).toBe(true);
    return (await response.json()) as { items: { id: string }[]; nextCursor: string | null };
  };
  const first = await read(endpoint);
  expect(first.nextCursor).toBeTruthy();
  const remaining = await read(`${endpoint}&cursor=${encodeURIComponent(first.nextCursor!)}`);
  expect(remaining.nextCursor).toBeNull();
  expect([...first.items, ...remaining.items].map(item => item.id).sort()).toEqual(expected.sort());
});

for (const width of [1280, 390]) {
  test(`contact search and create share a row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/contacts");
    const search = page.getByRole("searchbox", { name: "חיפוש אנשי קשר" });
    const action = page.getByRole("button", { name: "איש קשר חדש", exact: true });
    await expect(action).toBeVisible();
    const [s, a] = await Promise.all([search.boundingBox(), action.boundingBox()]);
    if (!s || !a) throw new Error("Missing contact toolbar geometry");
    expect(Math.abs(s.y + s.height / 2 - (a.y + a.height / 2))).toBeLessThanOrEqual(2);
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.x + a.width).toBeLessThanOrEqual(s.x);
    expect(s.x + s.width).toBeLessThanOrEqual(width);
    await action.click();
    await expect(page.getByRole("dialog", { name: "איש קשר חדש", exact: true })).toBeVisible();
  });
}
