import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { USER_ROLES } from "../../src/constants/user-role.constant.ts";
import { TEST_USERS } from "../../src/constants/test-users.constant.ts";
import { buildProjectRoute } from "../../src/utilities/route.utility.ts";
import { workspaceTab } from "../../src/pages/project-workspace.component.ts";
import { seedCustomer, seedStandaloneProject } from "../../src/api/seed-data.ts";
import { HTTP_METHODS, HTTP_STATUS } from "../../src/constants/http.constant.ts";
import { AUTOMATION_DIRECTORIES } from "../../src/constants/environment.constant.ts";
import { createTestDatabaseClient } from "../../src/environment/test-database-client.ts";

test("Engineering drawing retains manager and customer decisions against the reviewed PDF revision", async ({
  api,
  apiAs,
  page,
}, info) => {
  const customer = await seedCustomer(api);
  const project = await seedStandaloneProject(api, customer);
  const lead = await apiAs(TEST_USERS[USER_ROLES.ENGINEERING_LEAD]);
  const directory = join(AUTOMATION_DIRECTORIES.DATABASE, "fake-drive");
  const driveFileId = `qa-plan-${project.id}`;
  const driveMarker = join(directory, `version-${driveFileId}`);
  const path = `/engineering-drawings/${project.id}`;
  const database = createTestDatabaseClient();
  await database.connect();

  try {
    await database.query("UPDATE projects SET drive_folder_id = $2 WHERE id = $1", [
      project.id,
      `qa-project-${project.id}`,
    ]);
  } finally {
    await database.end();
  }

  const first = await api.send(HTTP_METHODS.POST, path, { driveFileId, previousVersion: 0 });
  expect(first.status()).toBe(HTTP_STATUS.CREATED);
  const firstRevision = (await first.json()) as { id: string; version: number };
  const workspace = buildProjectRoute(project.id);
  const currentStage = page
    .getByRole("list", { name: "שלבי הפרויקט", exact: true })
    .locator('[aria-current="step"]');
  await page.goto(workspace);
  await expect(currentStage).toContainText("תוכנית");
  const firstDecision = `${path}/${firstRevision.id}/decision`;
  const selfApproval = await api.send(HTTP_METHODS.POST, firstDecision, { action: "approve" });
  expect(selfApproval.status()).toBe(HTTP_STATUS.FORBIDDEN);
  const returned = await lead.send(HTTP_METHODS.POST, firstDecision, {
    action: "return",
    note: "יש לעדכן את הנמכת התקרה",
  });
  expect(returned.ok()).toBe(true);
  await mkdir(directory, { recursive: true });
  await writeFile(driveMarker, "2");
  const replacement = await api.send(HTTP_METHODS.POST, path, {
    driveFileId,
    previousVersion: firstRevision.version,
  });
  expect(replacement.status()).toBe(HTTP_STATUS.CREATED);
  const revision = (await replacement.json()) as {
    id: string;
    version: number;
    checklist: string[];
  };
  expect(revision.version).toBe(firstRevision.version + 1);
  expect(revision.checklist.length).toBeGreaterThan(0);
  const stale = await lead.send(HTTP_METHODS.POST, firstDecision, { action: "approve" });
  expect(stale.status()).toBe(HTTP_STATUS.CONFLICT);
  const decision = `${path}/${revision.id}/decision`;
  const approved = await lead.send(HTTP_METHODS.POST, decision, { action: "approve" });
  expect(approved.ok()).toBe(true);
  const pdf = await api.send(HTTP_METHODS.GET, `${path}/${revision.id}/pdf`);
  expect(pdf.ok()).toBe(true);
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  const sent = await api.send(HTTP_METHODS.POST, decision, {
    action: "send",
    recipient: "אדריכלית הפרויקט",
  });
  expect(sent.ok()).toBe(true);
  const accepted = await api.send(HTTP_METHODS.POST, decision, { action: "accept" });
  expect(accepted.ok()).toBe(true);
  const incomplete = await api.send(HTTP_METHODS.POST, decision, {
    action: "complete",
    checks: revision.checklist.slice(1),
  });
  expect(incomplete.ok()).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  const reviewUrl = `${workspace}?tab=files&fileView=review`;
  await page.goto(`${workspace}?tab=drawings`);
  await expect(page).toHaveURL(reviewUrl);
  await expect(workspaceTab(page, "files")).toHaveAttribute("aria-selected", "true");
  await expect(currentStage).toContainText("אישורים");
  await expect(page.getByRole("tab", { name: "תוכניות הנדסה", exact: true })).toHaveCount(0);
  const files = page.getByRole("tabpanel", { name: "קבצים", exact: true });
  const panel = files.getByRole("region", { name: "תוכניות הנדסיות", exact: true });
  await expect(panel).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(reviewUrl);
  await expect(panel).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const complete = panel.getByRole("button", { name: "סיום בדיקה הנדסית", exact: true });
  await expect(complete).toBeDisabled();
  await files
    .getByRole("button", { name: "בדיקת תוכנית", exact: true })
    .evaluate(el => el.scrollIntoView({ block: "start" }));
  await page.screenshot({ path: info.outputPath("drawing-review-mobile.png") });
  await panel.getByRole("button", { name: "תוכנית", exact: true }).click();
  await expect(panel.getByRole("link", { name: "הורדת גרסת PDF זו" })).toBeVisible();
  await panel.getByRole("button", { name: "בדיקה", exact: true }).click();
  for (const check of revision.checklist) {
    await panel.getByRole("checkbox", { name: check, exact: true }).check();
  }
  await complete.click();
  await expect(panel.getByText("הבדיקה ההנדסית הושלמה", { exact: true }).first()).toBeVisible();
  const drawings = await api.send(HTTP_METHODS.GET, path);
  expect(drawings.ok()).toBe(true);
  expect(await drawings.json()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        version: revision.version,
        status: "complete",
        events: expect.arrayContaining([
          expect.objectContaining({ status: "sent", recipient: "אדריכלית הפרויקט" }),
          expect.objectContaining({ status: "accepted" }),
          expect.objectContaining({ status: "complete", checks: revision.checklist }),
        ]),
      }),
    ]),
  );
});
