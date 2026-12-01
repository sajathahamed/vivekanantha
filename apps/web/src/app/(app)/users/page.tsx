"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionProfile } from "@/components/shell";
import { Badge, Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

type UserRow = { id: string; full_name: string; role: string; phone: string | null; is_active: boolean };

const roles = ["admin", "accountant", "teacher", "attendance_staff", "parent"];

export default function UsersPage() {
  const profile = useSessionProfile();
  const [rows, setRows] = useState<UserRow[]>([]);
  const [form, setForm] = useState({ fullName: "", email: "", password: "", role: "teacher", phone: "" });
  const [saving, setSaving] = useState(false);

  async function load() {
    const { data, error } = await createClient().from("user_profiles").select("id, full_name, role, phone, is_active").order("full_name");
    if (error) toast.error(errorMessage(error));
    setRows((data ?? []) as UserRow[]);
  }

  useEffect(() => { void load(); }, []);

  async function changeRole(id: string, role: string) {
    const { error } = await createClient().from("user_profiles").update({ role }).eq("id", id);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Role updated");
      await load();
    }
  }

  async function createUser() {
    setSaving(true);
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const payload = (await response.json()) as { error?: string };
    setSaving(false);
    if (!response.ok) toast.error(payload.error ?? "Could not create the user");
    else {
      toast.success("User created");
      setForm({ fullName: "", email: "", password: "", role: "teacher", phone: "" });
      await load();
    }
  }

  return (
    <div>
      <PageHeader title="Users and roles" description="Super Admin manages access. The service role key stays on the server." />
      <Card className="mb-4 grid gap-3 p-5 md:grid-cols-2">
        <Field label="Full name"><Input value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} /></Field>
        <Field label="Email"><Input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></Field>
        <Field label="Temporary password"><Input type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></Field>
        <Field label="Phone"><Input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field>
        <Field label="Role">
          <Select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
            {roles.filter((role) => profile?.role === "super_admin" || role !== "admin").map((role) => <option key={role} value={role}>{role.replaceAll("_", " ")}</option>)}
          </Select>
        </Field>
        <div className="self-end"><Button disabled={saving} onClick={() => void createUser()}>{saving ? "Creating…" : "Create user"}</Button></div>
      </Card>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500"><tr><th className="px-4 py-3">Name</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Active</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-slate-100">
                <td className="px-4 py-3">{row.full_name}<p className="text-xs text-slate-500">{row.phone}</p></td>
                <td className="px-4 py-3">
                  <Select value={row.role} disabled={row.id === profile?.id} onChange={(event) => void changeRole(row.id, event.target.value)}>
                    {["super_admin", ...roles].map((role) => <option key={role} value={role}>{role.replaceAll("_", " ")}</option>)}
                  </Select>
                </td>
                <td className="px-4 py-3"><Badge value={row.is_active ? "active" : "inactive"} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
