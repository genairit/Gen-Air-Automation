import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { escapeRegex } from "../utilities/regex.utility.ts";

const JENNY_COPY = {
  TITLE: "ג׳ני",
  LAUNCHER: "ג׳ני – עוזרת AI",
  INPUT: "הודעה לג׳ני",
  EMPTY: "היי, אני ג׳ני, איך אפשר לעזור בפרויקט הזה?",
  LOADING: "מחפשת במסמכים…",
  THREAD: "שיחה עם ג׳ני",
  SEND: "שליחה",
  RETRY: "נסו שוב",
  PROJECT: "פרויקט",
  APARTMENT: "דירה",
  ESTIMATE_MODE: "כתב כמויות",
  PURCHASE_MODE: "טיוטת רכש",
} as const;

type JennyMode = "chat" | "estimate" | "purchase";
const modeCopy: Record<Exclude<JennyMode, "chat">, string> = {
  estimate: JENNY_COPY.ESTIMATE_MODE,
  purchase: JENNY_COPY.PURCHASE_MODE,
};

export const createJennyPage = (page: Page) => {
  const dialog = page.getByRole("dialog", { name: JENNY_COPY.TITLE });
  const launcher = page.getByRole("button", { name: JENNY_COPY.LAUNCHER });
  const input = dialog.getByRole("textbox", { name: JENNY_COPY.INPUT });
  const send = dialog.getByRole("button", { name: JENNY_COPY.SEND });
  const thread = dialog.getByRole("log", { name: JENNY_COPY.THREAD });
  const retry = dialog.getByRole("button", { name: JENNY_COPY.RETRY });
  const greeting = dialog.getByText(JENNY_COPY.EMPTY);
  const loading = dialog.getByRole("status").filter({ hasText: JENNY_COPY.LOADING });
  const mode = (target: Exclude<JennyMode, "chat">) =>
    dialog.getByRole("button", { name: modeCopy[target], exact: true });
  const selectScope = async (label: string, name: string): Promise<void> => {
    await dialog.getByRole("combobox", { name: label, exact: true }).click();
    const picker = page.getByRole("dialog", { name: label, exact: true });
    await picker.getByRole("combobox", { name: label, exact: true }).fill(name);
    await picker.getByRole("option", { name: new RegExp(`^${escapeRegex(name)} · `) }).click();
    await expect(picker).toBeHidden();
  };
  const selectProject = (name: string) => selectScope(JENNY_COPY.PROJECT, name);
  const selectApartment = (name: string) => selectScope(JENNY_COPY.APARTMENT, name);
  const openProject = async (projectName: string, target: JennyMode = "chat"): Promise<void> => {
    await launcher.click();
    await selectProject(projectName);
    if (target !== "chat") {
      await mode(target).click();
    }
  };

  const ask = async (question: string): Promise<void> => {
    await input.fill(question);
    await send.click();
  };

  return {
    ask,
    dialog,
    greeting,
    input,
    launcher,
    loading,
    mode,
    openProject,
    retry,
    selectApartment,
    selectProject,
    thread,
  };
};
