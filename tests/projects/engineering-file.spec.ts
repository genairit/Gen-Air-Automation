import { randomUUID } from "node:crypto";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { buildApartmentRoute } from "../../src/utilities/route.utility.ts";
import { workspaceTab } from "../../src/pages/project-workspace.component.ts";
import { HTTP_METHODS, HTTP_STATUS } from "../../src/constants/http.constant.ts";
import { seedBuilding, seedCustomer, seedApartment } from "../../src/api/seed-data.ts";

test("An engineering file starts one general task and keeps its checklist isolated from sibling apartments", async ({
  api,
  page,
}) => {
  const building = await seedBuilding(api, await seedCustomer(api));
  const apartment = await seedApartment(api, building);
  const sibling = await seedApartment(api, building);
  const path = `/engineering-file/${apartment.id}`;
  const workspace = buildApartmentRoute(building.id, apartment.id);
  await page.goto(`${workspace}?tab=engineering`);
  await expect(workspaceTab(page, "overview")).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(`${workspace}?tab=overview`);
  const started = await Promise.all(
    Array.from({ length: 2 }, () =>
      api.send(HTTP_METHODS.POST, `${path}/slots`, { type: "general" }),
    ),
  );
  for (const response of started) {
    expect(response.ok()).toBe(true);
  }
  const [first, second] = await Promise.all(started.map(response => response.json()));
  expect(first).toMatchObject({ id: expect.any(String) });
  expect(second.id).toBe(first.id);
  const checklist = { text: "לוודא גובה תקרה", done: true };
  const itemId = randomUUID();
  const result = await api.send(
    HTTP_METHODS.PUT,
    `${path}/tasks/${first.id}/checklist/${itemId}`,
    checklist,
  );
  expect(result.ok()).toBe(true);
  const current = await api.send(HTTP_METHODS.GET, path);
  expect(current.status()).toBe(HTTP_STATUS.OK);
  const summary = await current.json();
  expect(summary.tasks).toEqual([
    expect.objectContaining({
      id: first.id,
      type: "general",
      checklist: [expect.objectContaining(checklist)],
    }),
  ]);
  const otherFile = await api.send(HTTP_METHODS.GET, `/engineering-file/${sibling.id}`);
  expect(otherFile.status()).toBe(HTTP_STATUS.OK);
  expect(await otherFile.json()).toMatchObject({ tasks: [] });

  await page.reload();
  const panel = page.getByRole("region", { name: "רשימת בדיקה", exact: true });
  await expect(panel.getByRole("checkbox", { name: checklist.text, exact: true })).toBeChecked();
  await panel.getByRole("textbox", { name: "פריט לבדיקה", exact: true }).fill("לתאם מדידה");
  await panel.getByRole("button", { name: "הוספה", exact: true }).click();
  await expect(panel.getByRole("checkbox", { name: "לתאם מדידה", exact: true })).toBeVisible();
  await page.goto(buildApartmentRoute(building.id, sibling.id));
  await expect(panel.getByRole("button", { name: "התחלת רשימת בדיקה", exact: true })).toBeVisible();
  await expect(panel.getByRole("checkbox")).toHaveCount(0);
});
