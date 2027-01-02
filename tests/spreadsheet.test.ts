import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { escapeCsvCell } from "../src/lib/csv-cell";
import { extractTextFromDocument } from "../src/lib/pdf/extract-text";
test("CSV text beginning with formulas is neutralized while numeric negatives stay numeric",()=>{
  assert.equal(escapeCsvCell("=1+1"),"'=1+1");
  assert.equal(escapeCsvCell("  @SUM(A1)"),"'  @SUM(A1)");
  assert.equal(escapeCsvCell(-42),"-42");
  assert.equal(escapeCsvCell("a,b"),'"a,b"');
});
test("upgraded XLSX parser reads a real synthetic workbook, including Hindi and Kannnada text",async()=>{
  const wb=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([["Item","Qty"],["ಪುಸ್ತಕ",3],["किताब",2]]);
  XLSX.utils.book_append_sheet(wb,sheet,"Invoices");
  const buf=Buffer.from(XLSX.write(wb,{type:"buffer",bookType:"xlsx"}));
  const text=await extractTextFromDocument(buf,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","test.xlsx");
  assert.match(text,/ಪುಸ್ತಕ,3/);
  assert.match(text,/किताब,2/);
});
