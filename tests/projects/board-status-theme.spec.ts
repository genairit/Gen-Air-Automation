import type { Locator } from "@playwright/test";
import { createBoardPage } from "../../src/pages/board.page.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { PROJECT_STATUS_NAMES } from "../../src/constants/domain.constant.ts";

const paintedBackground = (locator: Locator) =>
  locator.evaluate(node => {
    for (let element: Element | null = node; element; element = element.parentElement) {
      const background = getComputedStyle(element).backgroundColor;
      if (background !== "rgba(0, 0, 0, 0)" && background !== "transparent") return background;
    }
    return "";
  });

for (const mode of ["dark", "light"] as const) {
  test(`board status filter uses the ${mode} theme when closed, open and selected`, async ({
    page,
  }) => {
    await page.addInitScript(mode => localStorage.setItem("genair-color-mode", mode), mode);
    const board = createBoardPage(page);
    await board.goto();
    await expect(page.locator("html")).toHaveAttribute("data-color-mode", mode);
    const surface = mode === "dark" ? "rgb(25, 37, 55)" : "rgb(255, 255, 255)";
    const ink = mode === "dark" ? "rgb(231, 238, 248)" : "rgb(15, 23, 42)";
    const control = board.statusFilter;
    await expect.poll(() => paintedBackground(control)).toBe(surface);
    await expect(control).toHaveCSS("color", ink);
    await control.click();
    const list = page.getByRole("listbox");
    await expect(list).toBeVisible();
    await expect.poll(() => paintedBackground(list)).toBe(surface);
    const option = board.statusOption(PROJECT_STATUS_NAMES.COMPLETED);
    await expect.poll(() => paintedBackground(option)).toBe(surface);
    await expect(option.getByText(PROJECT_STATUS_NAMES.COMPLETED, { exact: true })).toHaveCSS(
      "color",
      ink,
    );
    await option.click();
    await expect(list).toBeHidden();
    await expect(control).toHaveValue(PROJECT_STATUS_NAMES.COMPLETED);
    await expect(control).toHaveCSS("color", ink);
    await expect.poll(() => paintedBackground(control)).toBe(surface);
    await control.click();
    await expect(option).toHaveAttribute("aria-selected", "true");
  });
}
