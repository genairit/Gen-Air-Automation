import { seedUser } from "../../src/api/seed-data.ts";
import { createLoginPage } from "../../src/pages/login.page.ts";
import { test, expect } from "../../src/fixtures/test.fixture.ts";
import { SETTINGS_COPY } from "../../src/constants/copy.constant.ts";
import { createSettingsPage } from "../../src/pages/settings.page.ts";
import { USER_ROLES } from "../../src/constants/user-role.constant.ts";
import { TEST_PASSWORD } from "../../src/constants/test-users.constant.ts";

const NEW_PASSWORD = "Changed456!";

const MISMATCHED_CONFIRMATION = `${NEW_PASSWORD}x`;
const WRONG_CURRENT_PASSWORD = "NotCurrent456!";

for (const width of [1280, 390]) {
  test(`appearance persists and password field labels fit on one line at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await createSettingsPage(page).goto();
    const appearance = page.getByRole("group", { name: "מראה האפליקציה" });
    for (const [name, mode] of [
      ["כהה", "dark"],
      ["בהיר", "light"],
    ]) {
      await appearance.getByRole("button", { name, exact: true }).click();
      await page.reload();
      await expect(appearance.getByRole("button", { name, exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(page.locator("html")).toHaveAttribute("data-color-mode", mode);
      if (width === 1280) {
        const logo = page
          .getByRole("complementary")
          .getByRole("img", { name: "GENAIR", exact: true });
        await expect(logo).toBeVisible();
        if (mode === "dark") {
          await expect(logo).toHaveCSS("mask-image", /url\(.+\)/);
          await expect(logo).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
          await expect(logo).toHaveCSS(
            "background-image",
            /rgb\(0, 173, 239\).*rgb\(138, 194, 250\)/,
          );
        } else {
          await expect(logo).toHaveAttribute("src", /.+/);
        }
      }
    }
    await expect(page.getByText(SETTINGS_COPY.STAGES_TITLE)).toHaveCount(0);
    for (const text of ["סיסמה נוכחית", "סיסמה חדשה", "אימות סיסמה"]) {
      const label = page.locator("label").filter({ hasText: text });
      await expect(label).toBeVisible();
      expect(
        await label.evaluate(element => {
          const range = document.createRange();
          const node = element.firstChild;
          if (!node || node.nodeType !== Node.TEXT_NODE)
            throw new Error("Password label text missing");
          range.selectNodeContents(node);
          return new Set(Array.from(range.getClientRects(), rect => rect.top)).size;
        }),
      ).toBe(1);
    }
  });
}

test("mismatched passwords keep the update button disabled", async ({ page }) => {
  const settingsPage = createSettingsPage(page);

  await settingsPage.goto();
  await settingsPage.fillPasswords(TEST_PASSWORD, NEW_PASSWORD, MISMATCHED_CONFIRMATION);

  await expect(settingsPage.updateButton).toBeDisabled();
});

test("password change rejects wrong current password, signs out and revokes old login", async ({
  api,
  openPageAs,
}) => {
  const user = await seedUser(api, USER_ROLES.SECRETARY);
  const page = await openPageAs(user);
  const settingsPage = createSettingsPage(page);
  const loginPage = createLoginPage(page);

  await settingsPage.goto();
  await settingsPage.fillPasswords(WRONG_CURRENT_PASSWORD, NEW_PASSWORD, NEW_PASSWORD);
  await settingsPage.updateButton.click();

  await expect(settingsPage.incorrectCurrentPassword).toBeVisible();
  await expect(settingsPage.currentPasswordInput).toHaveValue(WRONG_CURRENT_PASSWORD);
  await expect(loginPage.heading).toHaveCount(0);

  await settingsPage.fillPasswords(user.password, NEW_PASSWORD, NEW_PASSWORD);
  await settingsPage.updateButton.click();

  await expect(loginPage.heading).toBeVisible();
  await expect(settingsPage.reauthenticationNotice).toBeVisible();
  await loginPage.login(user);

  await expect(page.getByRole("alert")).toBeVisible();

  await loginPage.login({ email: user.email, password: NEW_PASSWORD });

  await expect(loginPage.heading).toBeHidden();
});
