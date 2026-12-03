import { createBoardPage } from "../../src/pages/board.page.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { PROJECT_TYPE_NAMES } from "../../src/constants/domain.constant.ts";

test("project type filters expose the selected pill and allow keyboard selection", async ({
  page,
}) => {
  const board = createBoardPage(page);
  await board.goto();
  const residential = board.typeFilter.getByRole("button", {
    name: PROJECT_TYPE_NAMES.PRIVATE_CLIENT,
    exact: true,
  });
  const commercial = board.typeFilter.getByRole("button", {
    name: PROJECT_TYPE_NAMES.COMMERCIAL,
    exact: true,
  });
  await residential.click();
  await expect(residential).toHaveAttribute("aria-pressed", "true");
  await commercial.focus();
  await commercial.press("Enter");
  await expect(commercial).toHaveAttribute("aria-pressed", "true");
  await expect(residential).toHaveAttribute("aria-pressed", "false");
});
