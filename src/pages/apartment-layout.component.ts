import {
  openProjectTasks,
  openWorkspaceTab,
  projectTasksDialog,
  projectDetailsDialog,
} from "./project-workspace.component.ts";

import { expect, type Page } from "@playwright/test";

export const expectApartmentTabLayout = async (page: Page): Promise<void> => {
  await openProjectTasks(page);
  const tasks = projectTasksDialog(page);
  await expect(tasks).toBeInViewport();
  await tasks.getByRole("button", { name: "סיום", exact: true }).click();
  await openWorkspaceTab(page, "details");
  const details = projectDetailsDialog(page);
  const inherited = details.getByText("נתונים מהפרויקט האב", { exact: true });
  const customer = details.getByText("לקוח קצה — דירה זו", { exact: true });
  await expect(inherited).toBeVisible();
  await expect(customer).toBeVisible();
  const [inheritedBox, customerBox] = await Promise.all([
    inherited.boundingBox(),
    customer.boundingBox(),
  ]);
  if (!inheritedBox || !customerBox) throw new Error("Expected both apartment detail columns");
  expect(inheritedBox.x).toBeLessThan(customerBox.x);
  await details.getByRole("button", { name: "סיום", exact: true }).click();
  await openWorkspaceTab(page, "files");
  await expect(tasks).toBeHidden();
  await expect(page.getByRole("tabpanel", { name: "קבצים", exact: true })).toBeVisible();
};
