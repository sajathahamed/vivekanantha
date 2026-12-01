"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select } from "@/components/ui";
import { formatDate, money } from "@/lib/format";
import { salaryPdf } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/client";
import { errorMessage, monthStart, monthValue } from "@/lib/utils";

type Payroll = {
  id: string;
  status: string;
  salary_type: string;
  basic_salary: number;
  allowances_total: number;
  deductions_total: number;
  advances_total: number;
  bonuses_total: number;
  net_salary: number;
  period_month: string;
  staff: { full_name: string; employee_code: string; designation: string } | { full_name: string; employee_code: string; designation: string }[] | null;
};

export default function PayrollPage() {
  const [month, setMonth] = useState(monthValue());
  const [rows, setRows] = useState<Payroll[]>([]);
  const [selected, setSelected] = useState<Payroll | null>(null);
  const [item, setItem] = useState({ type: "allowance", label: "Allowance", amount: "" });
  const [busy, setBusy] = useState(false);

  async function load(value = month) {
    const { data, error } = await createClient()
      .from("payroll")
      .select("id, status, salary_type, basic_salary, allowances_total, deductions_total, advances_total, bonuses_total, net_salary, period_month, staff(full_name, employee_code, designation)")
      .eq("period_month", monthStart(value))
      .order("created_at");
    if (error) toast.error(errorMessage(error));
    setRows((data ?? []) as Payroll[]);
  }

  useEffect(() => { void load(month); }, [month]);

  async function run(name: "calculate_payroll" | "approve_payroll") {
    setBusy(true);
    const { data, error } = await createClient().rpc(name, { p_month: monthStart(month) });
    setBusy(false);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success(`${name === "calculate_payroll" ? "Calculated" : "Approved"} ${data} records`);
      await load();
    }
  }

  async function addItem() {
    if (!selected) return;
    const { error } = await createClient().rpc("add_payroll_item", {
      p_payroll_id: selected.id,
      p_type: item.type,
      p_label: item.label,
      p_amount: Number(item.amount),
    });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Payroll item added");
      setSelected(null);
      await load();
    }
  }

  async function pay(row: Payroll) {
    const { error } = await createClient().rpc("mark_payroll_paid", {
      p_payroll_id: row.id,
      p_method: "bank_transfer",
      p_date: new Date().toISOString().slice(0, 10),
    });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Salary marked paid");
      await load();
    }
  }

  async function slip(row: Payroll) {
    const person = Array.isArray(row.staff) ? row.staff[0] : row.staff;
    const { data: institute } = await createClient().from("institutes").select("name, address, phone").limit(1).single();
    const { data: items } = await createClient().from("payroll_items").select("label, item_type, amount").eq("payroll_id", row.id);
    await salaryPdf({
      institute: institute ?? { name: "Smart Tuition Institute" },
      employee: person?.full_name ?? "",
      code: person?.employee_code ?? "",
      designation: person?.designation ?? "",
      month: formatDate(row.period_month),
      net: money(row.net_salary),
      status: row.status,
      rows: (items ?? []).map((entry) => [entry.label, entry.item_type, money(entry.amount)]),
    });
  }

  const expense = rows.filter((row) => ["approved", "paid"].includes(row.status)).reduce((sum, row) => sum + Number(row.net_salary), 0);

  return (
    <div>
      <PageHeader title="Payroll" description="Calculate draft salaries, review them, approve, then record payment.">
        <input className="h-10 rounded-lg border border-slate-200 px-3 text-sm" type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        <Button disabled={busy} onClick={() => void run("calculate_payroll")}>Calculate</Button>
        <Button variant="navy" disabled={busy} onClick={() => void run("approve_payroll")}>Approve drafts</Button>
      </PageHeader>
      <Card className="mb-4 p-4 text-sm">Approved and paid salary expense: {money(expense)}</Card>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500"><tr><th className="px-4 py-3">Employee</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Net</th><th className="px-4 py-3">Status</th><th className="px-4 py-3"></th></tr></thead>
          <tbody>
            {rows.map((row) => {
              const person = Array.isArray(row.staff) ? row.staff[0] : row.staff;
              return (
                <tr key={row.id} className="border-t border-slate-100">
                  <td className="px-4 py-3">{person?.full_name}<p className="text-xs text-slate-500">{person?.employee_code}</p></td>
                  <td className="px-4 py-3">{row.salary_type.replaceAll("_", " ")}</td>
                  <td className="px-4 py-3">{money(row.net_salary)}</td>
                  <td className="px-4 py-3"><Badge value={row.status} /></td>
                  <td className="px-4 py-3 text-right">
                    {row.status === "draft" ? <button className="text-indigo-700" onClick={() => setSelected(row)}>Add item</button> : null}
                    {row.status === "approved" ? <button className="ml-3 text-emerald-700" onClick={() => void pay(row)}>Mark paid</button> : null}
                    <button className="ml-3 text-slate-600" onClick={() => void slip(row)}>Slip</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Modal open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null); }} title="Allowance, deduction, advance, or bonus">
        <div className="grid gap-3">
          <Select value={item.type} onChange={(event) => setItem({ ...item, type: event.target.value })}>
            <option value="allowance">Allowance</option>
            <option value="deduction">Deduction</option>
            <option value="advance">Advance</option>
            <option value="bonus">Bonus</option>
          </Select>
          <Field label="Label"><Input value={item.label} onChange={(event) => setItem({ ...item, label: event.target.value })} /></Field>
          <Field label="Amount"><Input type="number" value={item.amount} onChange={(event) => setItem({ ...item, amount: event.target.value })} /></Field>
          <Button onClick={() => void addItem()}>Add to draft</Button>
        </div>
      </Modal>
    </div>
  );
}
