type Cell = string | number | null;

/** Text that starts like a formula would run when the file is opened, so it gets a ' in front. */
function cell(value: Cell): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const safe = /^[\s]*[=+\-@]/.test(value) || /^[\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** A file Excel opens in columns. The mark at the start makes it read Hindi correctly. */
export const toCsv = (rows: Cell[][]) => "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
