import {
  legacyDriveItem,
  registerLegacyDriveItems,
} from "../../src/environment/existing-drive-fixtures.ts";

import type { TGenAirApi } from "../../src/api/gen-air-api.ts";
import { quotationPage } from "../../src/api/quotation.api.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { URLS } from "../../src/constants/environment.constant.ts";
import { createProjectPage } from "../../src/pages/project.page.ts";
import { QUOTATION } from "../../src/constants/quotation.constant.ts";
import { readResponseRecord } from "../../src/api/existing-drive-folder.api.ts";
import { HTTP_METHODS, HTTP_STATUS } from "../../src/constants/http.constant.ts";
import { openWorkspaceTab } from "../../src/pages/project-workspace.component.ts";
import { seedBuilding, seedCustomer, seedStandaloneProject } from "../../src/api/seed-data.ts";
import { DRIVE_MANAGEMENT_COPY as COPY } from "../../src/constants/drive-management.constant.ts";

const plan = {
  name: "תוכנית אדריכלית.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"),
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

test("architect uploads create one building quotation and refresh the overview without a reload", async ({
  api,
  page,
  request,
}, info) => {
  const customer = await seedCustomer(api);
  const building = await seedBuilding(api, customer);
  const standalone = await seedStandaloneProject(api, await seedCustomer(api));
  const buildingRoot = await provisionDrive(api, building.id);
  const standaloneRoot = await provisionDrive(api, standalone.id);
  const architect = legacyDriveItem("01 חומר מהאדריכל", buildingRoot);
  const nested = legacyDriveItem("גרסאות", architect.id);
  const unrelated = legacyDriveItem("מסמכים אחרים", buildingRoot);
  const standaloneArchitect = legacyDriveItem("מהאדריכל", standaloneRoot);
  await registerLegacyDriveItems([architect, nested, unrelated, standaloneArchitect]);

  const listQuotations = async (id: string) =>
    quotationPage(await api.send(HTTP_METHODS.GET, `/quotation/project/${id}`));
  const upload = async (projectId: string, folderId: string, file = plan) => {
    const url = new URL(`/project-drive/${projectId}/files`, URLS.BACKEND);
    url.searchParams.set("folderId", folderId);
    const response = await request.post(url.href, {
      headers: { Authorization: `Bearer ${api.session.accessToken}` },
      multipart: { files: file },
    });
    expect(response.status()).toBe(HTTP_STATUS.CREATED);
    expect(await response.json()).toEqual([expect.objectContaining({ name: file.name })]);
  };

  await upload(building.id, unrelated.id);
  await upload(standalone.id, standaloneArchitect.id);
  expect((await listQuotations(building.id)).items).toEqual([]);
  expect((await listQuotations(standalone.id)).items).toEqual([]);

  const ui = createProjectPage(page);
  await ui.goto(building.id);
  const overview = page.getByRole("tabpanel", { name: "סקירה", exact: true });
  const quoteRow = overview.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "הצעת מחיר", exact: true }),
  });
  await expect(quoteRow.getByText("אין", { exact: true })).toBeVisible();
  const pageNavigations: string[] = [];
  page.on("request", navigation => {
    if (navigation.isNavigationRequest() && navigation.frame() === page.mainFrame()) {
      pageNavigations.push(navigation.url());
    }
  });
  await openWorkspaceTab(page, "files");
  await page.getByRole("button", { name: COPY.CHOOSE, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: architect.name, exact: true }).click();
  await dialog.getByRole("button", { name: nested.name, exact: true }).click();
  await dialog.getByRole("button", { name: COPY.SELECT, exact: true }).click();
  await ui.uploadInput.setInputFiles(plan);
  await expect(ui.driveCard.getByText(COPY.UPLOAD_SUCCESS, { exact: true })).toBeVisible();

  const { items: created } = await listQuotations(building.id);
  expect(created).toEqual([
    expect.objectContaining({
      id: expect.any(String),
      number: expect.any(String),
      projectId: building.id,
      customerId: customer.id,
      status: QUOTATION.STATUS.DRAFT,
    }),
  ]);
  const [quotation] = created;
  await openWorkspaceTab(page, "overview");
  await expect(
    quoteRow.getByRole("button", { name: `הצעת מחיר · ${quotation.number}`, exact: true }),
  ).toBeVisible();
  expect(pageNavigations).toEqual([]);
  await page.screenshot({ path: info.outputPath("architect-draft-in-overview.png") });

  await Promise.all([
    upload(building.id, nested.id),
    upload(building.id, architect.id, supplementaryImage),
  ]);
  const { items: afterAdditionalFiles } = await listQuotations(building.id);
  expect(afterAdditionalFiles.map(item => item.id)).toEqual([quotation.id]);
});
