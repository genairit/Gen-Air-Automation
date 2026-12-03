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

export const buildingPlanPdf = (planId: string) =>
  buildTextPdf([
    "Building A - floor 2 mechanical takeoff",
    `Apartment 24, repeat 3, EMD 65T - plan ${planId}`,
    "Pipes 1.9,8.3,2.8 m; PM ducts 4.5,3.3 m, 2 bends",
    "Supply grilles 0.7,1.1,1.1,0.85; returns 0.9,1.1,0.9; 1 filter; shelter supply",
  ]);

export type CommercialScenario =
  "saved-rate" | "alternatives" | "priced" | "missing-price" | "missing-sheet" | "low-margin";
export const commercialPlanPdf = (id: string, scenario: CommercialScenario) =>
  buildTextPdf([
    `Commercial ${scenario} plan ${id} M-04 rev 2, scale 5/5; two units, circuit C1, ref ${scenario === "saved-rate" ? "IN-MC" : "MC-54000"}; ${scenario === "alternatives" ? "alternate option B uses three units;" : ""} ${scenario === "missing-sheet" ? "sheet register expects M-07 rev 1" : "register complete"}`,
    `${scenario === "missing-price" ? "Pricing not supplied" : scenario === "saved-rate" ? "price list net 650; extracted selling rate 2000" : "supplier-02 net 520 overrides list net 650; install cost 50 sell 100"}; general expenses ${scenario === "low-margin" ? "500" : "10"}`,
  ]);
function commercialTakeoff(sourceId: string, scenario: CommercialScenario) {
  const sheet = { number: "M-04", revision: "2" };
  const source = {
    sourceId,
    page: 2,
    installationCost: 50,
    installationSelling: 100,
    sellingRate: null,
  };
  const takeoff = {
    expectedSheets:
      scenario === "missing-sheet" ? [sheet, { number: "M-07", revision: "1" }] : [sheet],
    receivedSheets: [
      { ...sheet, sourceId, page: 1, knownDimensionMetres: 5, drawingDimensionMetres: 5 },
    ],
    inclusions: ["אספקה והתקנה"],
    exclusions: [],
    manufacturer: "",
    targetMargin: null,
    questions: [],
    options: [
      {
        name: "חלופה א",
        generalExpenses: scenario === "low-margin" ? 500 : 10,
        lines: [
          {
            sheetNumber: sheet.number,
            revision: sheet.revision,
            location: "חדר 1",
            system: "VRF",
            floor: "1",
            circuit: "C1",
            catalogueReference: scenario === "saved-rate" ? "IN-MC" : "MC-54000",
            description: scenario === "saved-rate" ? "התקנה" : "יחידה פנימית",
            kind: scenario === "saved-rate" ? "other" : "equipment",
            unit: "יחידה",
            quantity: 2,
            basis: "טבלת ציוד לפי קומה",
            reconciled: true,
            priceSources:
              scenario === "missing-price"
                ? []
                : scenario === "saved-rate"
                  ? [
                      {
                        ...source,
                        version: "list-only",
                        kind: "price_list",
                        net: 650,
                        sellingRate: 2000,
                      },
                    ]
                  : [
                      { ...source, version: "2026-12", kind: "price_list", net: 650 },
                      { ...source, version: "supplier-02", kind: "supplier_offer", net: 520 },
                    ],
          },
        ],
      },
    ],
  };
  if (scenario === "alternatives") {
    const alternate = structuredClone(takeoff.options[0]);
    alternate.name = "חלופה ב";
    alternate.lines[0].quantity = 3;
    takeoff.options.push(alternate);
  }
  return takeoff;
}
export const architectReceiptPath = (planId: string) =>
  join(AUTOMATION_DIRECTORIES.DATABASE, `response-receipt-${planId}.json`);

export async function answerArchitectAnalysis(body: unknown) {
  if (!isRecord(body) || body.store !== false || !Array.isArray(body.input)) {
    throw new Error("Expected a non-stored Responses request");
  }
  const format = isRecord(body.text) && isRecord(body.text.format) && body.text.format.name;
  if (
    format !== "architect_plan_takeoff" &&
    format !== "building_apartment_takeoff" &&
    format !== "commercial_hvac_takeoff"
  )
    throw new Error("Unexpected takeoff format");
  let commercial;
  const apartments = [];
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
      if (format === "commercial_hvac_takeoff") {
        const match = bytes
          .toString("ascii")
          .match(
            /Commercial (saved-rate|alternatives|priced|missing-price|missing-sheet|low-margin) plan ([a-f0-9-]+)/,
          );
        if (!match) continue;
        const [, scenario, id] = match;
        if (!bytes.equals(commercialPlanPdf(id, scenario as CommercialScenario)))
          throw new Error("Incomplete commercial plan fixture");
        commercial = commercialTakeoff(sourceId, scenario as CommercialScenario);
        await writeFile(
          architectReceiptPath(id),
          JSON.stringify({ sourceId, sha256: createHash("sha256").update(bytes).digest("hex") }),
        );
        continue;
      }
      if (format === "building_apartment_takeoff") {
        const id = bytes
          .toString("ascii")
          .match(/Apartment 24, repeat 3, EMD 65T - plan ([a-f0-9-]+)/)?.[1];
        if (!id) continue;
        if (!bytes.equals(buildingPlanPdf(id))) throw new Error("Incomplete building plan fixture");
        await writeFile(
          architectReceiptPath(id),
          JSON.stringify({ sourceId, sha256: createHash("sha256").update(bytes).digest("hex") }),
        );
        apartments.push({
          sourceId,
          page: 2,
          evidence: "Apartment 24, repeat 3, EMD 65T",
          name: "דירה 24",
          building: "A",
          floor: "2",
          count: 3,
          system: "mc",
          equipment: "EMD 65T",
          units: [],
          condensers: [],
          piping: [1.9, 8.3, 2.8],
          duct: "pm",
          ductSegments: [4.5, 3.3],
          bends: 2,
          supplyGrilles: [0.7, 1.1, 1.1, 0.85],
          returnGrilles: [0.9, 1.1, 0.9],
          filterGrilles: 1,
          shelterSupply: true,
          heatedArea: 0,
          extras: [],
          ventilation: [],
        });
        continue;
      }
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
  const text = JSON.stringify(
    format === "commercial_hvac_takeoff"
      ? (commercial ?? {
          expectedSheets: [],
          receivedSheets: [],
          inclusions: [],
          exclusions: [],
          manufacturer: "",
          targetMargin: null,
          questions: ["Missing commercial measurements"],
          options: [],
        })
      : format === "building_apartment_takeoff"
        ? {
            scope: "ac",
            apartments,
            publicLines: [],
            questions: apartments.length
              ? []
              : ["Missing apartment equipment and quantities in plan"],
          }
        : {
            areas,
            questions: areas.length ? [] : ["No measured quantities in the drawing"],
          },
  );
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
