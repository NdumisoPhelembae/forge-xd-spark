import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileSafe, toCsv } from "./csv";

describe("CSV export", () => {
  it("quotes commas, quotes and new lines, and blocks spreadsheet formulas", () => {
    assert.equal(
      toCsv(
        ["A", "B"],
        [
          ["x, y", 'say "hi"'],
          ["=SUM(A1)", 3],
          ["line\nbreak", null],
        ],
      ),
      'A,B\r\n"x, y","say ""hi"""\r\n\'=SUM(A1),3\r\n"line\nbreak",',
    );
  });
  it("makes safe file names", () => {
    assert.equal(fileSafe("GhostTraders.co / Report"), "ghosttraders-co-report");
  });
});
