import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { downloadBlob } from "./utils";

export type PdfInstitute = {
  name: string;
  address?: string | null;
  phone?: string | null;
  payment_instructions?: string | null;
};

type Table = { headers: string[]; rows: string[][] };

async function document(title: string) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  return { pdf, font, bold };
}

function header(
  page: PDFPage,
  bold: PDFFont,
  font: PDFFont,
  institute: PdfInstitute,
  title: string,
  subtitle: string,
) {
  page.drawRectangle({ x: 0, y: 760, width: 595, height: 82, color: rgb(0.043, 0.122, 0.227) });
  page.drawText(institute.name, { x: 40, y: 804, size: 16, font: bold, color: rgb(1, 1, 1) });
  page.drawText([institute.address, institute.phone].filter(Boolean).join("  ·  ") || "Tuition management", {
    x: 40,
    y: 784,
    size: 9,
    font,
    color: rgb(0.8, 0.84, 0.9),
  });
  page.drawText(title, { x: 40, y: 724, size: 16, font: bold, color: rgb(0.06, 0.09, 0.16) });
  page.drawText(subtitle, { x: 40, y: 706, size: 10, font, color: rgb(0.33, 0.38, 0.45) });
}

function drawTable(
  page: PDFPage,
  font: PDFFont,
  bold: PDFFont,
  table: Table,
  startY: number,
) {
  let y = startY;
  const x = 40;
  const widths = table.headers.map((_, index) => (index === 0 ? 180 : (515 - 180) / Math.max(table.headers.length - 1, 1)));
  const drawRow = (cells: string[], emphasized: boolean) => {
    let cursor = x;
    if (emphasized) {
      page.drawRectangle({ x: 36, y: y - 6, width: 523, height: 18, color: rgb(0.93, 0.95, 0.98) });
    }
    cells.forEach((cell, index) => {
      const text = cell.length > 42 ? `${cell.slice(0, 39)}...` : cell;
      page.drawText(text || "—", {
        x: cursor + 4,
        y,
        size: 8,
        font: emphasized ? bold : font,
        color: rgb(0.1, 0.14, 0.2),
      });
      cursor += widths[index] ?? 80;
    });
    y -= 18;
  };
  drawRow(table.headers, true);
  for (const row of table.rows) {
    if (y < 60) break;
    drawRow(row, false);
  }
  return y;
}

function lines(page: PDFPage, font: PDFFont, pairs: [string, string][], y: number) {
  pairs.forEach(([label, value]) => {
    page.drawText(label, { x: 40, y, size: 10, font, color: rgb(0.35, 0.4, 0.48) });
    page.drawText(value || "—", { x: 190, y, size: 10, font, color: rgb(0.07, 0.1, 0.16) });
    y -= 16;
  });
  return y;
}

async function save(pdf: PDFDocument, filename: string, preview = false) {
  const bytes = await pdf.save();
  const blob = new Blob([Uint8Array.from(bytes)], { type: "application/pdf" });
  if (preview) {
    window.open(URL.createObjectURL(blob), "_blank", "noopener,noreferrer");
    return blob;
  }
  downloadBlob(blob, filename);
  return blob;
}

export async function attendancePdf(options: {
  institute: PdfInstitute;
  className: string;
  grade: string;
  subject: string;
  teacher: string;
  when: string;
  totals: { enrolled: number; present: number; absent: number; percentage: number };
  rows: string[][];
  preview?: boolean;
}) {
  const { pdf, font, bold } = await document(`Attendance ${options.className}`);
  const page = pdf.addPage([595, 842]);
  header(page, bold, font, options.institute, "Attendance report", `${options.className}  ·  ${options.when}`);
  let y = lines(page, font, [
    ["Grade", options.grade],
    ["Subject", options.subject],
    ["Teacher", options.teacher],
    ["Enrolled", String(options.totals.enrolled)],
    ["Present", String(options.totals.present)],
    ["Absent", String(options.totals.absent)],
    ["Attendance", `${options.totals.percentage}%`],
  ], 680);
  drawTable(page, font, bold, { headers: ["Student", "ID", "Status", "Time"], rows: options.rows }, y - 10);
  return save(pdf, `attendance-${options.className.replaceAll(" ", "-").toLowerCase()}.pdf`, options.preview);
}

export async function invoicePdf(options: {
  institute: PdfInstitute;
  invoice: {
    number: string;
    date: string;
    due: string;
    student: string;
    studentCode: string;
    grade: string;
    subtotal: string;
    discount: string;
    previous: string;
    total: string;
    paid: string;
    balance: string;
    status: string;
  };
  rows: string[][];
  preview?: boolean;
}) {
  const { pdf, font, bold } = await document(options.invoice.number);
  const page = pdf.addPage([595, 842]);
  header(page, bold, font, options.institute, "Tax invoice", options.invoice.number);
  let y = lines(page, font, [
    ["Invoice date", options.invoice.date],
    ["Due date", options.invoice.due],
    ["Status", options.invoice.status],
    ["Student", options.invoice.student],
    ["Student ID", options.invoice.studentCode],
    ["Grade", options.invoice.grade],
  ], 680);
  y = drawTable(page, font, bold, { headers: ["Description", "Fee", "Discount", "Total"], rows: options.rows }, y - 8);
  y = lines(page, font, [
    ["Subtotal", options.invoice.subtotal],
    ["Discounts", options.invoice.discount],
    ["Previous balance", options.invoice.previous],
    ["Total", options.invoice.total],
    ["Amount paid", options.invoice.paid],
    ["Remaining", options.invoice.balance],
  ], y - 8);
  page.drawText(options.institute.payment_instructions || "Please quote the invoice number with your payment.", {
    x: 40,
    y: Math.max(y - 24, 48),
    size: 9,
    font,
    color: rgb(0.25, 0.3, 0.38),
    maxWidth: 500,
  });
  return save(pdf, `${options.invoice.number}.pdf`, options.preview);
}

export async function receiptPdf(options: {
  institute: PdfInstitute;
  receipt: string;
  student: string;
  amount: string;
  method: string;
  paidAt: string;
  invoice: string;
  balance: string;
  preview?: boolean;
}) {
  const { pdf, font, bold } = await document(options.receipt);
  const page = pdf.addPage([595, 842]);
  header(page, bold, font, options.institute, "Payment receipt", options.receipt);
  lines(page, font, [
    ["Student", options.student],
    ["Invoice", options.invoice],
    ["Amount", options.amount],
    ["Method", options.method],
    ["Paid at", options.paidAt],
    ["Remaining balance", options.balance],
  ], 680);
  return save(pdf, `${options.receipt}.pdf`, options.preview);
}

export async function salaryPdf(options: {
  institute: PdfInstitute;
  employee: string;
  code: string;
  designation: string;
  month: string;
  rows: string[][];
  net: string;
  status: string;
  preview?: boolean;
}) {
  const { pdf, font, bold } = await document(`Salary ${options.employee}`);
  const page = pdf.addPage([595, 842]);
  header(page, bold, font, options.institute, "Salary slip", options.month);
  let y = lines(page, font, [
    ["Employee", options.employee],
    ["Employee ID", options.code],
    ["Designation", options.designation],
    ["Status", options.status],
  ], 680);
  y = drawTable(page, font, bold, { headers: ["Item", "Type", "Amount"], rows: options.rows }, y - 8);
  lines(page, font, [["Net salary", options.net]], y - 8);
  return save(pdf, `salary-${options.code}.pdf`, options.preview);
}

export async function studentPdf(options: {
  institute: PdfInstitute;
  student: Record<string, string>;
  rows: string[][];
  preview?: boolean;
}) {
  const { pdf, font, bold } = await document(options.student["Student ID"] || "Student");
  const page = pdf.addPage([595, 842]);
  header(page, bold, font, options.institute, "Student profile", options.student.Name || "");
  let y = lines(page, font, Object.entries(options.student), 680);
  drawTable(page, font, bold, { headers: ["Class", "Fee", "Status"], rows: options.rows }, y - 10);
  return save(pdf, `student-${options.student["Student ID"] || "profile"}.pdf`, options.preview);
}

export async function reportPdf(title: string, institute: PdfInstitute, subtitle: string, table: Table, preview = false) {
  const { pdf, font, bold } = await document(title);
  const page = pdf.addPage([595, 842]);
  header(page, bold, font, institute, title, subtitle);
  drawTable(page, font, bold, table, 670);
  return save(pdf, `${title.replaceAll(" ", "-").toLowerCase()}.pdf`, preview);
}
