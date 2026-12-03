import { randomUUID } from "node:crypto";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { USER_ROLES } from "../../src/constants/user-role.constant.ts";
import { TEST_USERS } from "../../src/constants/test-users.constant.ts";
import { seedCustomer, seedStandaloneProject } from "../../src/api/seed-data.ts";
import { HTTP_METHODS, HTTP_STATUS } from "../../src/constants/http.constant.ts";

test("A project estimate requires manager authorization and answered questions before correction", async ({
  api,
  apiAs,
  openPageAs,
}) => {
  const engineer = await apiAs(TEST_USERS[USER_ROLES.ENGINEER]);
  const lead = await apiAs(TEST_USERS[USER_ROLES.ENGINEERING_LEAD]);
  const customer = await seedCustomer(api);
  const project = await seedStandaloneProject(api, customer);
  const requestId = randomUUID();
  const estimates = "/engineering-estimates";
  const path = `${estimates}/${requestId}`;
  const created = await engineer.send(HTTP_METHODS.POST, estimates, {
    name: "כתב כמויות לבדיקת אישורים",
    projectId: project.id,
    requestId,
  });
  expect(created.status()).toBe(HTTP_STATUS.CREATED);
  expect(await created.json()).toMatchObject({ id: requestId, preparationStep: 1, version: 1 });
  const preparation = `${path}/preparation`;
  const opened = await engineer.send(HTTP_METHODS.POST, preparation, {
    version: 1,
    nextStep: 2,
  });
  expect(opened.status()).toBe(HTTP_STATUS.OK);
  const denied = await engineer.send(HTTP_METHODS.POST, preparation, {
    version: 2,
    nextStep: 3,
  });
  expect(denied.status()).toBe(HTTP_STATUS.FORBIDDEN);
  const leadPage = await openPageAs(TEST_USERS[USER_ROLES.ENGINEERING_LEAD]);
  await leadPage.goto(`${estimates}?estimate=${requestId}`);
  await leadPage.getByRole("button", { name: "שלבים ותוכניות", exact: true }).click();
  await leadPage.getByRole("button", { name: "אישור הוצאה לפירוק תוכניות" }).click();
  await expect(leadPage.getByText("שלב 3 מתוך 8 · פירוק תוכניות")).toBeVisible();
  const read = await engineer.send(HTTP_METHODS.GET, path);
  expect(read.status()).toBe(HTTP_STATUS.OK);
  expect(await read.json()).toMatchObject({ version: 3, preparationStep: 3 });
  const stale = await lead.send(HTTP_METHODS.POST, preparation, { version: 2, nextStep: 3 });
  expect(stale.status()).toBe(HTTP_STATUS.CONFLICT);
  const clarifying = await engineer.send(HTTP_METHODS.POST, preparation, {
    version: 3,
    nextStep: 4,
  });
  expect(clarifying.status()).toBe(HTTP_STATUS.OK);

  const question = {
    id: randomUUID(),
    prompt: "מה הגובה המאושר?",
    options: ["2.6 מטר", "2.8 מטר"],
    answer: null,
  };
  const unresolved = await engineer.send(HTTP_METHODS.PATCH, path, {
    version: 4,
    questions: [question],
  });
  expect(unresolved.status()).toBe(HTTP_STATUS.OK);
  const blocked = await engineer.send(HTTP_METHODS.POST, preparation, {
    version: 5,
    nextStep: 5,
  });
  expect(blocked.status()).toBe(HTTP_STATUS.BAD_REQUEST);
  const resolved = await engineer.send(HTTP_METHODS.PATCH, path, {
    version: 5,
    questions: [{ ...question, answer: question.options[0] }],
  });
  expect(resolved.status()).toBe(HTTP_STATUS.OK);
  const corrections = await engineer.send(HTTP_METHODS.POST, preparation, {
    version: 6,
    nextStep: 5,
  });
  expect(corrections.status()).toBe(HTTP_STATUS.OK);
  expect(await corrections.json()).toMatchObject({ preparationStep: 5, version: 7 });
});
