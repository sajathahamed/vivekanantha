import { downloadBlob } from "./utils";

function escapeCell(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function downloadExcel(filename: string, rows: Record<string, unknown>[]) {
  const headers = Object.keys(rows[0] ?? { Message: "No rows" });
  const head = headers.map((header) => `<th>${escapeCell(header)}</th>`).join("");
  const body = (rows.length ? rows : [{ Message: "No rows" }])
    .map((row) => `<tr>${headers.map((header) => `<td>${escapeCell(row[header])}</td>`).join("")}</tr>`)
    .join("");
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8"></head><body><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></body></html>`;
  downloadBlob(new Blob([html], { type: "application/vnd.ms-excel" }), filename.endsWith(".xls") ? filename : `${filename}.xls`);
}
