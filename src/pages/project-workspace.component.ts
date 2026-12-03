import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

const TAB_LABELS = {
  overview: "סקירה",
  tasks: "משימות",
  files: "קבצים",
  apartments: "דירות",
  quotations: "הצעות מחיר",
  orders: "הזמנות",
  details: "פרטים",
  people: "אנשי קשר וצוות",
  history: "היסטוריה",
  technical: "נתונים טכניים",
} as const;

export const workspaceTab = (page: Page, tab: keyof typeof TAB_LABELS) =>
  page.getByRole("tab", { name: TAB_LABELS[tab], exact: true });

export const projectTasksDialog = (page: Page) =>
  page.getByRole("dialog", { name: "משימות בפרויקט", exact: true });

export const projectDetailsDialog = (page: Page) =>
  page.getByRole("dialog", { name: "פרטים נוספים", exact: true });

export const openProjectTasks = async (page: Page) => {
  await page.getByRole("button", { name: "הצגת הכול · משימה", exact: true }).click();
  await expect(projectTasksDialog(page)).toBeVisible();
};

export const openWorkspaceTab = async (page: Page, tab: keyof typeof TAB_LABELS) => {
  if (tab === "details") {
    const tabControl = workspaceTab(page, tab);
    const dialog = projectDetailsDialog(page);
    if (await dialog.isVisible()) return;
    const detailsButton = page.getByRole("button", { name: "פרטים נוספים", exact: true });
    await expect(tabControl.or(detailsButton)).toBeVisible();
    if (await tabControl.isVisible()) await tabControl.click();
    else {
      await detailsButton.click();
      await expect(dialog).toBeVisible();
    }
    return;
  }
  await workspaceTab(page, tab).click();
};
