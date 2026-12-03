import { join } from "node:path";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { buildTextPdf } from "./jenny-drive-fixture.ts";
import { isRecord } from "../utilities/guard.utility.ts";
import { AUTOMATION_DIRECTORIES } from "../constants/environment.constant.ts";

export const architectPlanPdf = (sku: string) =>
  buildTextPdf([
    "Ground floor mechanical plan",
    `Level A - 3 floors - 2 units per floor - SKU ${sku}`,
  ]);

export const architectReceiptPath = (sku: string) =>
  join(AUTOMATION_DIRECTORIES.DATABASE, `response-receipt-${sku}.json`);

export async function answerArchitectAnalysis(body: unknown) {
  if (!isRecord(body) || body.store !== false || !Array.isArray(body.input)) {
    throw new Error("Expected a non-stored Responses request");
  }
  const areas = [];
  for (const message of body.input) {
    if (!isRecord(message) || !Array.isArray(message.content)) continue;
    let sourceId: string | undefined;
    for (const part of message.content) {
      if (!isRecord(part)) continue;
      if (part.type === "input_text" && typeof part.text === "string") {
        const label: unknown = JSON.parse(part.text);
        sourceId =
          isRecord(label) && typeof label.sourceId === "string" ? label.sourceId : undefined;
      }
      if (part.type !== "input_file" || typeof part.file_data !== "string") continue;
      const prefix = "data:application/pdf;base64,";
      if (!sourceId || !part.file_data.startsWith(prefix))
        throw new Error("Missing PDF or Drive source identifier");
      const bytes = Buffer.from(part.file_data.slice(prefix.length), "base64");
      const sku = bytes
        .toString("ascii")
        .match(/Level A - 3 floors - 2 units per floor - SKU (QA-[a-f0-9-]+)/)?.[1];
      if (!sku) continue;
      if (!bytes.equals(architectPlanPdf(sku)))
        throw new Error("PDF page contents did not match the test drawing");
      await writeFile(
        architectReceiptPath(sku),
        JSON.stringify({ sourceId, sha256: createHash("sha256").update(bytes).digest("hex") }),
      );
      const measured = {
        sourceId,
        page: 2,
        evidence: "2 units per floor on Level A",
        sku,
        quantity: 2,
      };
      areas.push({
        name: "Level A",
        repeatCount: 3,
        // A repeated model citation represents the same measured units.
        lines: [measured, { ...measured }],
      });
    }
  }
  const text = JSON.stringify({
    areas,
    questions: areas.length ? [] : ["No measured quantities in the drawing"],
  });
  return {
    id: "resp_qa_architect",
    object: "response",
    status: "completed",
    output: [
      {
        id: "msg_qa_architect",
        type: "message",
        status: "completed",
        role: "assistant",
        content: [{ type: "output_text", text, annotations: [] }],
      },
    ],
  };
}
