import {
  seedTask,
  seedCustomer,
  linkToProject,
  seedStandaloneProject,
} from "../../src/api/seed-data.ts";

import { createTasksPage } from "../../src/pages/tasks.page.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { expectTabSelected } from "../../src/pages/tab.component.ts";
import { USER_ROLES } from "../../src/constants/user-role.constant.ts";
import { TASK_STATUSES } from "../../src/constants/domain.constant.ts";
import { TEST_USERS } from "../../src/constants/test-users.constant.ts";
import { HTTP_METHODS, HTTP_STATUS } from "../../src/constants/http.constant.ts";

test("A waiting task shows its project and remembers a rescheduled follow-up", async ({
  api,
  apiAs,
  openPageAs,
}) => {
  const engineer = await apiAs(TEST_USERS[USER_ROLES.ENGINEER]);
  const project = await seedStandaloneProject(api, await seedCustomer(api));
  const task = await seedTask(api, {
    assigneeId: engineer.session.user.id,
    link: linkToProject(project),
  });
  const path = `/task/${task.id}`;
  const status = await api.send(HTTP_METHODS.PATCH, `${path}/status`, {
    status: TASK_STATUSES.WAITING_FOR_RESPONSE,
  });
  expect(status.status()).toBe(HTTP_STATUS.OK);
  const waiting = await status.json();
  const followUp = new Date(waiting.followUpAt).getTime();
  const hoursUntilFollowUp = (followUp - Date.now()) / (60 * 60 * 1000);
  expect(hoursUntilFollowUp).toBeGreaterThan(70);
  expect(hoursUntilFollowUp).toBeLessThan(74);

  const page = await openPageAs(TEST_USERS[USER_ROLES.ENGINEER]);
  const queue = createTasksPage(page);
  await queue.goto();
  await expect(queue.tab("בטיפולי")).toBeVisible();
  await expect(queue.tab("דורש אישור")).toBeVisible();
  await queue.tab("ממתין לתשובה").click();
  const row = queue.findRow(task.title);
  await expect(row).toContainText(project.name);
  await row.click();
  await page.getByRole("button", { name: "עדכון מעקב" }).click();
  const recipient = "אדריכלית הפרויקט";
  const nextDate = new Date(followUp + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await page.getByRole("textbox", { name: "ממי ממתינים לתשובה?" }).fill(recipient);
  await page.getByLabel("תאריך מעקב").fill(nextDate);
  await page.getByRole("button", { name: "שמירת מעקב" }).click();
  await expect(page.getByText(recipient, { exact: false })).toBeVisible();
  const saved = await api.send(HTTP_METHODS.GET, path);
  expect(saved.status()).toBe(HTTP_STATUS.OK);
  expect(await saved.json()).toMatchObject({
    waitingFor: recipient,
    followUpAt: expect.stringContaining(nextDate),
  });
  const stale = await api.send(HTTP_METHODS.PATCH, `${path}/follow-up`, {
    waitingFor: "תשובה שנתיישנה",
    followUpAt: `${nextDate}T12:00:00Z`,
    expectedUpdatedAt: waiting.updatedAt,
  });
  expect(stale.status()).toBe(HTTP_STATUS.CONFLICT);
  await page.goBack();
  await expectTabSelected(queue.tab("ממתין לתשובה"));
  await expect(queue.findRow(task.title)).toContainText(recipient);
});
