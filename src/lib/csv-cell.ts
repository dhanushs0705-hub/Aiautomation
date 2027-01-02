/** Prevent spreadsheet formula execution when exporting untrusted text fields. */
export function escapeCsvCell(value: unknown): string {
  let text = String(value ?? "");
  if (typeof value === "string" && (/^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text))) text = "'" + text;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g,'""')}"` : text;
}
