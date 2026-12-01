"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Field, Input, PageHeader } from "@/components/ui";
import { downloadExcel } from "@/lib/excel";
import { money } from "@/lib/format";
import { reportPdf } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/client";
import { errorMessage, monthStart, monthValue } from "@/lib/utils";

export default function ReportsPage() {
  const [from, setFrom] = useState(new Date().toISOString().slice(0, 10));
  const [month, setMonth] = useState(monthValue());
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [title, setTitle] = useState("Report");

  async function institute() {
    const { data } = await createClient().from("institutes").select("name, address, phone").limit(1).single();
    return data ?? { name: "Smart Tuition Institute" };
  }

  async function run(kind: string) {
    const supabase = createClient();
    try {
      if (kind === "attendance") {
        const { data, error } = await supabase.from("attendance_records").select("status, students(full_name, student_code), class_sessions!inner(session_date, classes(name))").eq("class_sessions.session_date", from);
        if (error) throw error;
        setTitle("Daily attendance");
        setRows((data ?? []).map((row) => ({
          Student: first(row.students)?.full_name,
          ID: first(row.students)?.student_code,
          Class: first(first(row.class_sessions)?.classes)?.name,
          Status: row.status,
        })));
      } else if (kind === "enrollment") {
        const { data, error } = await supabase.from("student_enrollments").select("status, students(full_name), classes(name, subjects(name))").eq("status", "active");
        if (error) throw error;
        setTitle("Enrollment");
        setRows((data ?? []).map((row) => {
          const course = first(row.classes) as { name?: string; subjects?: { name?: string } | { name?: string }[] | null } | null;
          const subject = course?.subjects;
          const subjectName = Array.isArray(subject) ? subject[0]?.name : subject?.name;
          return {
            Student: first(row.students)?.full_name,
            Class: course?.name,
            Subject: subjectName,
          };
        }));
      } else if (kind === "fees") {
        const { data, error } = await supabase.from("invoices").select("invoice_number, status, total_amount, amount_paid, balance, students(full_name)").eq("period_month", monthStart(month));
        if (error) throw error;
        setTitle("Fee collection");
        setRows((data ?? []).map((row) => ({
          Invoice: row.invoice_number,
          Student: first(row.students)?.full_name,
          Status: row.status,
          Total: row.total_amount,
          Paid: row.amount_paid,
          Balance: row.balance,
        })));
      } else if (kind === "outstanding") {
        const { data, error } = await supabase.from("invoices").select("invoice_number, balance, due_date, students(full_name)").in("status", ["unpaid", "partially_paid", "overdue"]).gt("balance", 0);
        if (error) throw error;
        setTitle("Outstanding balances");
        setRows((data ?? []).map((row) => ({
          Invoice: row.invoice_number,
          Student: first(row.students)?.full_name,
          Due: row.due_date,
          Balance: row.balance,
        })));
      } else if (kind === "payroll") {
        const { data, error } = await supabase.from("payroll").select("status, net_salary, staff(full_name, designation)").eq("period_month", monthStart(month));
        if (error) throw error;
        setTitle("Payroll");
        setRows((data ?? []).map((row) => ({
          Employee: first(row.staff)?.full_name,
          Designation: first(row.staff)?.designation,
          Net: row.net_salary,
          Status: row.status,
        })));
      } else {
        const { data: income } = await supabase.from("payments").select("amount").eq("status", "completed").neq("method", "carry_forward").gte("paid_at", monthStart(month));
        const { data: payroll } = await supabase.from("payroll").select("net_salary").eq("period_month", monthStart(month)).in("status", ["approved", "paid"]);
        const collected = (income ?? []).reduce((sum, row) => sum + Number(row.amount), 0);
        const salaries = (payroll ?? []).reduce((sum, row) => sum + Number(row.net_salary), 0);
        setTitle("Income and expenses");
        setRows([
          { Item: "Fee collections", Amount: collected },
          { Item: "Salary expenses", Amount: salaries },
          { Item: "Operating result", Amount: collected - salaries },
        ]);
      }
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  async function exportPdf() {
    const info = await institute();
    const headers = Object.keys(rows[0] ?? { Message: "No rows" });
    await reportPdf(title, info, month, {
      headers,
      rows: (rows.length ? rows : [{ Message: "No rows" }]).map((row) => headers.map((header) => String(row[header] ?? ""))),
    });
  }

  return (
    <div>
      <PageHeader title="Reports" description="Operational and financial exports for the institute." />
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Day"><Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></Field>
        <Field label="Month"><Input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></Field>
      </Card>
      <div className="mb-4 flex flex-wrap gap-2">
        {[
          ["attendance", "Daily attendance"],
          ["enrollment", "Enrollment"],
          ["fees", "Fee collection"],
          ["outstanding", "Outstanding"],
          ["payroll", "Payroll"],
          ["profit", "Income and expenses"],
        ].map(([kind, label]) => (
          <Button key={kind} variant="outline" onClick={() => void run(kind)}>{label}</Button>
        ))}
        <Button onClick={() => downloadExcel(`${title}.xls`, rows)}>Excel</Button>
        <Button variant="navy" onClick={() => void exportPdf()}>PDF</Button>
      </div>
      <Card className="overflow-x-auto p-4">
        <h2 className="mb-3 font-medium">{title}</h2>
        {rows.length === 0 ? <p className="text-sm text-slate-500">Choose a report. Amounts use the stored invoice and payment records.</p> : (
          <table className="w-full text-left text-sm">
            <thead><tr>{Object.keys(rows[0]).map((header) => <th key={header} className="px-2 py-2 text-slate-500">{header}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index} className="border-t border-slate-100">
                  {Object.entries(row).map(([key, value]) => <td key={key} className="px-2 py-2">{typeof value === "number" && /amount|total|paid|balance|net/i.test(key) ? money(value) : String(value ?? "")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function first<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}
