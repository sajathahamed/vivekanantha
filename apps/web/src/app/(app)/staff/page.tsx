"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionProfile } from "@/components/shell";
import { Badge, Button, Field, Input, Modal, PageHeader, Select } from "@/components/ui";
import { money } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

type Staff = {
  id: string;
  employee_code: string;
  full_name: string;
  category: string;
  designation: string;
  phone: string | null;
  employment_status: string;
  salary_type: string;
  basic_salary: number;
};

const categories = ["teacher", "administrative", "accountant", "assistant", "other"];

export default function StaffPage() {
  const profile = useSessionProfile();
  const [rows, setRows] = useState<Staff[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ full_name: "", phone: "", category: "teacher", designation: "Teacher", salary_type: "fixed_monthly", basic_salary: "0", address: "" });

  async function load() {
    const { data, error } = await createClient().from("staff").select("id, employee_code, full_name, category, designation, phone, employment_status, salary_type, basic_salary").is("deleted_at", null).order("full_name");
    if (error) toast.error(errorMessage(error));
    setRows((data ?? []) as Staff[]);
  }

  useEffect(() => { void load(); }, []);

  async function save() {
    if (!profile || form.full_name.trim().length < 2) {
      toast.error("Enter the employee name");
      return;
    }
    const { error } = await createClient().from("staff").insert({
      institute_id: profile.institute_id,
      full_name: form.full_name.trim(),
      phone: form.phone || null,
      category: form.category,
      designation: form.designation,
      salary_type: form.salary_type,
      basic_salary: Number(form.basic_salary || 0),
      address: form.address || null,
    });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Staff member added");
      setOpen(false);
      await load();
    }
  }

  const canAdd = profile && ["super_admin", "admin"].includes(profile.role);

  return (
    <div>
      <PageHeader title="Staff" description="Teachers, accountants, assistants, and other employees.">
        {canAdd ? <Button onClick={() => setOpen(true)}>Add staff</Button> : null}
      </PageHeader>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500"><tr><th className="px-4 py-3">Employee</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Pay</th><th className="px-4 py-3">Status</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-slate-100">
                <td className="px-4 py-3"><Link className="font-medium text-indigo-700" href={`/staff/${row.id}`}>{row.full_name}</Link><p className="text-xs text-slate-500">{row.employee_code} · {row.phone}</p></td>
                <td className="px-4 py-3 capitalize">{row.category.replaceAll("_", " ")} · {row.designation}</td>
                <td className="px-4 py-3">{row.salary_type.replaceAll("_", " ")} · {money(row.basic_salary)}</td>
                <td className="px-4 py-3"><Badge value={row.employment_status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal open={open} onOpenChange={setOpen} title="Add staff">
        <div className="grid gap-3">
          <Field label="Full name"><Input value={form.full_name} onChange={(event) => setForm({ ...form, full_name: event.target.value })} /></Field>
          <Field label="Phone"><Input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field>
          <Field label="Category"><Select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>{categories.map((item) => <option key={item} value={item}>{item}</option>)}</Select></Field>
          <Field label="Designation"><Input value={form.designation} onChange={(event) => setForm({ ...form, designation: event.target.value })} /></Field>
          <Field label="Salary type">
            <Select value={form.salary_type} onChange={(event) => setForm({ ...form, salary_type: event.target.value })}>
              <option value="fixed_monthly">Fixed monthly</option>
              <option value="per_class">Per class</option>
              <option value="per_hour">Per hour</option>
              <option value="commission">Commission</option>
            </Select>
          </Field>
          <Field label="Basic salary"><Input type="number" value={form.basic_salary} onChange={(event) => setForm({ ...form, basic_salary: event.target.value })} /></Field>
          <Button onClick={() => void save()}>Save</Button>
        </div>
      </Modal>
    </div>
  );
}
