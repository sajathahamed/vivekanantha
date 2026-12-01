import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function errorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export const DAYS = [
  { id: 1, label: "Mon" },
  { id: 2, label: "Tue" },
  { id: 3, label: "Wed" },
  { id: 4, label: "Thu" },
  { id: 5, label: "Fri" },
  { id: 6, label: "Sat" },
  { id: 7, label: "Sun" },
];

export function dayLabels(days: number[] | null | undefined) {
  return DAYS.filter((day) => days?.includes(day.id))
    .map((day) => day.label)
    .join(", ");
}

export function monthValue(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function monthStart(value: string) {
  return `${value}-01`;
}

export function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function attendanceRate(present: number, enrolled: number) {
  if (!enrolled) return 0;
  return round2((present / enrolled) * 100);
}

export function netSalary(parts: {
  base: number;
  allowances: number;
  bonuses: number;
  deductions: number;
  advances: number;
}) {
  return round2(parts.base + parts.allowances + parts.bonuses - parts.deductions - parts.advances);
}

export function applyDiscount(
  fee: number,
  discount?: { type: "percentage" | "fixed"; value: number } | null,
) {
  if (!discount) return { discount: 0, total: round2(fee) };
  const cut =
    discount.type === "percentage"
      ? round2((fee * discount.value) / 100)
      : Math.min(discount.value, fee);
  return { discount: cut, total: round2(fee - cut) };
}
