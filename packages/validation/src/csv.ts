/**
 * A small RFC 4180 reader: one delimiter, optional double quotes with doubled quotes inside, CRLF,
 * LF or CR line ends, a UTF-8 byte order mark tolerated. Cells are returned as text; nothing is
 * parsed here, so a rule can report exactly what the file said.
 */
export interface CsvTable {
  header: string[];
  /** One entry per data line, in file order; a blank line is skipped. */
  rows: string[][];
}

/**
 * Every line of a delimited file, blank ones included (one empty cell), so a line's place here is
 * the row a spreadsheet shows it on. A quote opens only where a cell starts: one inside a cell is
 * a character of it, as an inch mark is, and never swallows the lines after it.
 */
export function csvLines(text: string, delimiter: string): string[][] {
  const input = text.startsWith('\ufeff') ? text.slice(1) : text;
  const lines: string[][] = [];
  let cell = '';
  let line: string[] = [];
  let quoted = false;
  /** Something of the line has been read, so the end of the file ends a line too. */
  let open = false;
  let i = 0;
  const endLine = (): void => {
    line.push(cell);
    lines.push(line);
    cell = '';
    line = [];
    open = false;
  };
  while (i < input.length) {
    const ch = input[i] ?? '';
    i += 1;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (input[i] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i] === '\n') i += 1;
      endLine();
      continue;
    }
    open = true;
    if (ch === delimiter) {
      line.push(cell);
      cell = '';
    } else if (ch === '"' && cell.trim() === '') quoted = true;
    else cell += ch;
  }
  if (open) endLine();
  return lines;
}

export function parseCsv(text: string): CsvTable {
  const lines = csvLines(text, ',').filter((line) => line.length > 1 || line[0] !== '');
  const header = (lines[0] ?? []).map((h) => h.trim());
  return { header, rows: lines.slice(1) };
}

/** Writes rows as CSV, quoting a cell only when it needs it. */
export function toCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const cell = (value: string): string =>
    /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\n') + '\n';
}
