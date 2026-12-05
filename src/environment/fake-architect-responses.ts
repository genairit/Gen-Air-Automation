import { join } from "node:path";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { buildTextPdf } from "./jenny-drive-fixture.ts";
import { isRecord } from "../utilities/guard.utility.ts";
import { AUTOMATION_DIRECTORIES } from "../constants/environment.constant.ts";

type PricingScenario =
  | "saved-rate"
  | "alternatives"
  | "priced"
  | "missing-price"
  | "missing-sheet"
  | "low-margin"
  | "unnumbered-sheet";
type ResidentialScenario = "priced" | "partial" | "saved-rate";

function pricedPlanPdf(id: string, scenario: PricingScenario) {
  const measurements = "M-04 rev 2, floor 1, room 1, two units";
  return buildTextPdf([
    `Commercial ${scenario} plan ${id}; ${measurements}; scale check labelled 5m, vector 5m; reconciled with equipment schedule; supply and install; circuit C1, ref ${scenario === "saved-rate" ? "IN-MC" : "MC-54000"}; ${scenario === "alternatives" ? "alternate option B uses three units;" : ""} ${scenario === "missing-sheet" ? "sheet register expects M-07 rev 1" : "register complete"}`,
    `${scenario === "missing-price" ? "Pricing not supplied" : scenario === "saved-rate" ? "price list net 650; extracted selling rate 2000" : "supplier-02 net 520 overrides list net 650"}; install cost 50 sell 100; general expenses ${scenario === "low-margin" ? "1000" : "10"}`,
  ]);
}

export const commercialPlanPdf = (id: string, scenario: PricingScenario) =>
  pricedPlanPdf(id, scenario);

export const RESIDENTIAL_PLAN = {
  AREA: "דירה טיפוס A",
  REPEAT_COUNT: 3,
  UNMODELLED_DESCRIPTION: "מאייד עילי בחדר שינה",
  UNMODELLED_EVIDENCE: "סמל מאייד עילי ללא דגם בחדר שינה",
  UNKNOWN_SKU: "XX-404",
  UNKNOWN_DESCRIPTION: "מאייד עילי במטבח",
} as const;

export const residentialPlanPdf = (id: string, scenario: ResidentialScenario) =>
  buildTextPdf([
    `Residential ${scenario} plan ${id}; apartment type A repeated 3 times per the apartment schedule`,
    scenario === "saved-rate"
      ? "one mini-central installation IN-MC per apartment"
      : `living room and bedroom: two wall units WA-12300; ${scenario === "partial" ? "master bedroom: one wall unit without a model; kitchen: one wall unit XX-404; service balcony: one VRF condenser EQ-LG200" : "service balcony: one multi condenser MU-01"}`,
  ]);

function residentialAreas(sourceId: string, scenario: ResidentialScenario) {
  const line = (
    sku: string,
    role: string,
    description: string,
    quantity: number,
    evidence: string,
  ) => ({ sku, role, description, quantity, evidence, sourceId, page: 2 });
  const lines =
    scenario === "saved-rate"
      ? [line("IN-MC", "other", "התקנת מזגן מיני מרכזי", 1, "התקנה אחת לכל דירה")]
      : [
          line("WA-12300", "wall", "מאייד עילי בסלון ובחדר", 2, "שני סמלי מאייד עילי WA-12300"),
          ...(scenario === "partial"
            ? [
                line(
                  "",
                  "wall",
                  RESIDENTIAL_PLAN.UNMODELLED_DESCRIPTION,
                  1,
                  RESIDENTIAL_PLAN.UNMODELLED_EVIDENCE,
                ),
                line(
                  RESIDENTIAL_PLAN.UNKNOWN_SKU,
                  "wall",
                  RESIDENTIAL_PLAN.UNKNOWN_DESCRIPTION,
                  1,
                  "מאייד עילי XX-404 במטבח",
                ),
                line("EQ-LG200", "vrf-outdoor", "מעבה VRF במרפסת שירות", 1, "מעבה EQ-LG200"),
              ]
            : [line("MU-01", "outdoor", "מעבה מולטי במרפסת שירות", 1, "מעבה MU-01")]),
        ];
  return [{ name: RESIDENTIAL_PLAN.AREA, repeatCount: RESIDENTIAL_PLAN.REPEAT_COUNT, lines }];
}

function pricedTakeoff(sourceId: string, scenario: PricingScenario) {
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
      {
        ...sheet,
        number: scenario === "unnumbered-sheet" ? "" : sheet.number,
        sourceId,
        page: 1,
        knownDimensionMetres: 5,
        drawingDimensionMetres: 5,
      },
    ],
    inclusions: ["אספקה והתקנה"],
    exclusions: [],
    manufacturer: "",
    targetMargin: null,
    questions: [],
    options: [
      {
        name: "חלופה א",
        generalExpenses: scenario === "low-margin" ? 1000 : 10,
        lines: [
          {
            sheetNumber: scenario === "unnumbered-sheet" ? "" : sheet.number,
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
  if (format !== "architect_plan_takeoff" && format !== "commercial_hvac_takeoff")
    throw new Error("Unexpected takeoff format");
  let priced;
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
            /Commercial (saved-rate|alternatives|priced|missing-price|missing-sheet|low-margin|unnumbered-sheet) plan ([a-f0-9-]+)/,
          );
        if (!match) continue;
        const [, scenario, id] = match;
        if (!bytes.equals(pricedPlanPdf(id, scenario as PricingScenario)))
          throw new Error("Incomplete priced plan fixture");
        priced = pricedTakeoff(sourceId, scenario as PricingScenario);
        await writeFile(
          architectReceiptPath(id),
          JSON.stringify({ sourceId, sha256: createHash("sha256").update(bytes).digest("hex") }),
        );
        continue;
      }
      const residential = bytes
        .toString("ascii")
        .match(/Residential (priced|partial|saved-rate) plan ([a-f0-9-]+)/);
      if (!residential) continue;
      const [, scenario, id] = residential;
      if (!bytes.equals(residentialPlanPdf(id, scenario as ResidentialScenario)))
        throw new Error("Incomplete residential plan fixture");
      if (!/indoor and outdoor/.test(String(body.instructions)))
        throw new Error("Missing residential unit-count instructions for the building PDF");
      await writeFile(
        architectReceiptPath(id),
        JSON.stringify({ sourceId, sha256: createHash("sha256").update(bytes).digest("hex") }),
      );
      areas.push(...residentialAreas(sourceId, scenario as ResidentialScenario));
    }
  }
  const text = JSON.stringify(
    format === "commercial_hvac_takeoff"
      ? (priced ?? {
          expectedSheets: [],
          receivedSheets: [],
          inclusions: [],
          exclusions: [],
          manufacturer: "",
          targetMargin: null,
          questions: ["Missing verified measurements"],
          options: [],
        })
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
