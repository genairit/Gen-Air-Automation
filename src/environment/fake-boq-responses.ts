import { isRecord } from "../utilities/guard.utility.ts";

export const BOQ_IMPORT_FIXTURE = {
  SHEET: "QA BOQ",
  ITEM: "מפזר אוויר לבדיקה",
  QUANTITY: "12",
  UNIT: "יחידה",
  PRICE: "100",
  PDF_LINE: "QA BOQ | Return air diffuser | Each | 12 | 100",
} as const;

export const isBoqImportRequest = (body: unknown): boolean =>
  isRecord(body) &&
  isRecord(body.text) &&
  isRecord(body.text.format) &&
  body.text.format.name === "bill_of_quantities";

export function answerBoqImport(body: unknown) {
  if (!isRecord(body) || body.store !== false || typeof body.input !== "string") {
    throw new Error("Expected a non-stored bill of quantities text request");
  }
  const workbookRow = `${BOQ_IMPORT_FIXTURE.SHEET}, row 2: 1: ${BOQ_IMPORT_FIXTURE.ITEM} | 2: ${BOQ_IMPORT_FIXTURE.UNIT} | 3: ${BOQ_IMPORT_FIXTURE.QUANTITY} | 4: ${BOQ_IMPORT_FIXTURE.PRICE}`;
  const workbook = body.input.split("\n").includes(workbookRow);
  const pdf = body.input === `Page 1:\n${BOQ_IMPORT_FIXTURE.PDF_LINE}`;
  if (!workbook && !pdf) {
    throw new Error("Expected readable worksheet cells or PDF page text");
  }
  const rows = [
    {
      sku: null,
      description: workbook ? BOQ_IMPORT_FIXTURE.ITEM : "Return air diffuser",
      unit: workbook ? BOQ_IMPORT_FIXTURE.UNIT : "Each",
      quantity: BOQ_IMPORT_FIXTURE.QUANTITY,
      filePrice: BOQ_IMPORT_FIXTURE.PRICE,
      location: workbook ? `${BOQ_IMPORT_FIXTURE.SHEET}, row 2` : "Page 1",
    },
  ];
  return {
    id: "resp_qa_boq_import",
    object: "response",
    status: "completed",
    output: [
      {
        id: "msg_qa_boq_import",
        type: "message",
        status: "completed",
        role: "assistant",
        content: [{ type: "output_text", text: JSON.stringify({ rows }), annotations: [] }],
      },
    ],
  };
}
