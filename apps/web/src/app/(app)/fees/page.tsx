"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionProfile } from "@/components/shell";
import { Badge, Button, Card, Field, Input, PageHeader, Select, Stat } from "@/components/ui";
import { downloadExcel } from "@/lib/excel";
import { formatDate, money } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { errorMessage, monthStart, monthValue } from "@/lib/utils";

type Invoice = {
  id: string;
  invoice_number: string;
  status: string;
  total_amount: number;
  amount_paid: number;
  balance: number;
  due_date: string;
  students: { full_name: string; student_code: string } | { full_name: string; student_code: string }[] | null;
};

export default function FeesPage() {
  const profile = useSessionProfile();
  const [month, setMonth] = useState(monthValue());
  const [rows, setRows] = useState<Invoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [students, setStudents] = useState<{ id: string; full_name: string }[]>([]);
  const [discount, setDiscount] = useState({ student_id: "", name: "Scholarship", discount_type: "percentage", value: "10", reason: "" });

  async function load(value = month) {
    const { data, error } = await createClient()
      .from("invoices")
      .select("id, invoice_number, status, total_amount, amount_paid, balance, due_date, students(full_name, student_code)")
      .eq("period_month", monthStart(value))
      .neq("status", "cancelled")
      .order("invoice_number");
    if (error) toast.error(errorMessage(error));
    setRows((data ?? []) as Invoice[]);
  }

  useEffect(() => {
    void load(month);
    void createClient().from("students").select("id, full_name").eq("status", "active").order("full_name").then(({ data }) => setStudents(data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  async function saveDiscount() {
    if (!profile || !discount.student_id || !discount.name.trim()) {
      toast.error("Choose a student and name the discount");
      return;
    }
    const { error } = await createClient().from("discounts").insert({
      institute_id: profile.institute_id,
      student_id: discount.student_id,
      name: discount.name.trim(),
      discount_type: discount.discount_type,
      value: Number(discount.value),
      reason: discount.reason || null,
    });
    if (error) toast.error(errorMessage(error));
    else toast.success("Discount will apply the next time invoices are generated");
  }

  async function generate() {
    setBusy(true);
    const { data, error } = await createClient().rpc("generate_monthly_invoices", { p_month: monthStart(month) });
    setBusy(false);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success(`Generated ${data} invoices`);
      await load();
    }
  }

  const expected = rows.reduce((sum, row) => sum + Number(row.total_amount), 0);
  const collected = rows.reduce((sum, row) => sum + Number(row.amount_paid), 0);
  const balance = rows.reduce((sum, row) => sum + Number(row.balance), 0);
  const overdue = rows.filter((row) => row.status === "overdue").reduce((sum, row) => sum + Number(row.balance), 0);
  const student = (row: Invoice) => (Array.isArray(row.students) ? row.students[0] : row.students);

  return (
    <div>
      <PageHeader title="Monthly fees" description="Fees follow each student’s enrolled subjects. Partial payments stay on the invoice.">
        <input className="h-10 rounded-lg border border-slate-200 px-3 text-sm" type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        <Button disabled={busy} onClick={() => void generate()}>{busy ? "Generating…" : "Generate invoices"}</Button>
        <Button variant="outline" onClick={() => downloadExcel(`fees-${month}.xls`, rows.map((row) => ({
          Invoice: row.invoice_number,
          Student: student(row)?.full_name ?? "",
          Status: row.status,
          Total: row.total_amount,
          Paid: row.amount_paid,
          Balance: row.balance,
        })))}>Export</Button>
      </PageHeader>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Expected" value={money(expected)} />
        <Stat label="Collected" value={money(collected)} />
        <Stat label="Remaining" value={money(balance)} />
        <Stat label="Overdue" value={money(overdue)} />
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card className="p-4 text-sm">Paid students: {rows.filter((row) => row.status === "paid").length}</Card>
        <Card className="p-4 text-sm">Partially paid: {rows.filter((row) => row.status === "partially_paid" || (row.status === "overdue" && Number(row.amount_paid) > 0)).length}</Card>
        <Card className="p-4 text-sm">Unpaid: {rows.filter((row) => Number(row.amount_paid) === 0 && row.status !== "paid").length}</Card>
      </div>
      <Card className="mb-4 grid gap-3 p-4 md:grid-cols-4">
        <Field label="Student scholarship">
          <Select value={discount.student_id} onChange={(event) => setDiscount({ ...discount, student_id: event.target.value })}>
            <option value="">Select student</option>
            {students.map((student) => <option key={student.id} value={student.id}>{student.full_name}</option>)}
          </Select>
        </Field>
        <Field label="Name"><Input value={discount.name} onChange={(event) => setDiscount({ ...discount, name: event.target.value })} /></Field>
        <Field label="Type">
          <Select value={discount.discount_type} onChange={(event) => setDiscount({ ...discount, discount_type: event.target.value })}>
            <option value="percentage">Percentage</option>
            <option value="fixed">Fixed amount</option>
          </Select>
        </Field>
        <Field label="Value"><Input value={discount.value} onChange={(event) => setDiscount({ ...discount, value: event.target.value })} /></Field>
        <Button variant="outline" onClick={() => void saveDiscount()}>Save discount</Button>
      </Card>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Invoice</th>
              <th className="px-4 py-3 font-medium">Student</th>
              <th className="px-4 py-3 font-medium">Due</th>
              <th className="px-4 py-3 font-medium">Balance</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-slate-100">
                <td className="px-4 py-3"><Link className="text-indigo-700" href={`/invoices/${row.id}`}>{row.invoice_number}</Link></td>
                <td className="px-4 py-3">{student(row)?.full_name}<p className="text-xs text-slate-500">{student(row)?.student_code}</p></td>
                <td className="px-4 py-3">{formatDate(row.due_date)}</td>
                <td className="px-4 py-3">{money(row.balance)}</td>
                <td className="px-4 py-3"><Badge value={row.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
