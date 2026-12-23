import { describe, expect, it } from "vitest";
import { csvCell } from "./csv-cell";

/** The cells a program sees that splits the line at `sep`. */
function cellsAt(line: string, sep: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (line[i + 1] === '"') cell += line[++i];
      else quoted = false;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep || ch === "\n" || ch === "\r") {
      cells.push(cell);
      cell = "";
    } else cell += ch;
  }
  return [...cells, cell];
}

describe("csvCell", () => {
  it("leaves ordinary text alone and quotes what needs it", () => {
    expect(csvCell("Autohaus Müller")).toBe("Autohaus Müller");
    expect(csvCell("Weg 1, 01219 Dresden")).toBe('"Weg 1, 01219 Dresden"');
    expect(csvCell("Weg 1, 01219 Dresden", ";")).toBe("Weg 1, 01219 Dresden");
    expect(csvCell('Halle "Nord"')).toBe('"Halle ""Nord"""');
    expect(csvCell("a-b = c + d")).toBe("a-b = c + d");
  });

  it("starts no cell like a formula, whichever separator the reader uses", () => {
    for (const value of [
      "=1+1",
      "+1",
      "-1",
      "@A1",
      "\t=1+1",
      "\r=1+1",
      "a;=1+1",
      "a,=1+1",
      "a\n=1+1",
      "a\t=1+1",
      'a;"=1+1"',
      'a,"=1+1"',
      'a;"";=1+1',
    ])
      for (const written of [",", ";"])
        for (const read of [",", ";", "\t"])
          for (const cell of cellsAt(
            `x${written}${csvCell(value, written)}`,
            read,
          ))
            expect(cell, JSON.stringify([value, written, read])).not.toMatch(
              /^\s*"*[=+\-@]/,
            );
  });
});
