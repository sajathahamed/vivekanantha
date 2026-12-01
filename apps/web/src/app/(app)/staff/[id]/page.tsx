"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionProfile } from "@/components/shell";
import { Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { formatDate, money } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { dayLabels, errorMessage } from "@/lib/utils";

type Staff = {
  id: string;
  institute_id: string;
  user_id: string | null;
  employee_code: string;
  full_name: string;
  phone: string | null;
  address: string | null;
  nic_passport: string | null;
  category: string;
  designation: string;
  joining_date: string;
  employment_status: string;
  salary_type: string;
  basic_salary: number;
};

export default function StaffDetailPage() {
  const params = useParams<{ id: string }>();
  const profile = useSessionProfile();
  const [staff, setStaff] = useState<Staff | null>(null);
  const [structure, setStructure] = useState({ salary_type: "fixed_monthly", basic_amount: "0", per_class_rate: "0", per_hour_rate: "0", commission_rate: "0" });
  const [bank, setBank] = useState({ bank_name: "", bank_branch: "", account_number: "" });
  const [bankVisible, setBankVisible] = useState(false);
  const [classes, setClasses] = useState<{ id: string; name: string; schedule_days: number[]; start_time: string }[]>([]);
  const [hours, setHours] = useState({ date: new Date().toISOString().slice(0, 10), hours: "2", status: "present" });
  const [users, setUsers] = useState<{ id: string; full_name: string }[]>([]);

  async function load() {
    const supabase = createClient();
    const { data, error } = await supabase.from("staff").select("*").eq("id", params.id).single();
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    const row = data as Staff;
    setStaff(row);
    const [salary, assignments, bankResult, userResult] = await Promise.all([
      supabase.from("salary_structures").select("*").eq("staff_id", row.id).maybeSingle(),
      supabase.from("teacher_assignments").select("classes(id, name, schedule_days, start_time)").eq("staff_id", row.id),
      supabase.from("staff_bank_details").select("bank_name, bank_branch, account_number").eq("staff_id", row.id).maybeSingle(),
      supabase.from("user_profiles").select("id, full_name").in("role", ["teacher", "admin", "accountant", "attendance_staff"]),
    ]);
    if (salary.data) {
      setStructure({
        salary_type: salary.data.salary_type,
        basic_amount: String(salary.data.basic_amount),
        per_class_rate: String(salary.data.per_class_rate),
        per_hour_rate: String(salary.data.per_hour_rate),
        commission_rate: String(salary.data.commission_rate),
      });
    } else {
      setStructure((current) => ({ ...current, salary_type: row.salary_type, basic_amount: String(row.basic_salary) }));
    }
    setClasses(
      (assignments.data ?? [])
        .map((item) => (Array.isArray(item.classes) ? item.classes[0] : item.classes))
        .filter((item): item is NonNullable<typeof item> => Boolean(item)) as unknown as typeof classes,
    );
    if (bankResult.error) setBankVisible(false);
    else {
      setBankVisible(true);
      if (bankResult.data) setBank(bankResult.data);
    }
    setUsers(userResult.data ?? []);
  }

  useEffect(() => { void load(); }, [params.id]);

  async function saveStaff() {
    if (!staff) return;
    const { error } = await createClient().from("staff").update({
      full_name: staff.full_name,
      phone: staff.phone,
      address: staff.address,
      nic_passport: staff.nic_passport,
      designation: staff.designation,
      employment_status: staff.employment_status,
      salary_type: staff.salary_type,
      basic_salary: staff.basic_salary,
      user_id: staff.user_id,
    }).eq("id", staff.id);
    if (error) toast.error(errorMessage(error));
    else toast.success("Staff profile saved");
  }

  async function saveStructure() {
    if (!staff) return;
    const payload = {
      institute_id: staff.institute_id,
      staff_id: staff.id,
      salary_type: structure.salary_type,
      basic_amount: Number(structure.basic_amount || 0),
      per_class_rate: Number(structure.per_class_rate || 0),
      per_hour_rate: Number(structure.per_hour_rate || 0),
      commission_rate: Number(structure.commission_rate || 0),
    };
    const { error } = await createClient().from("salary_structures").upsert(payload, { onConflict: "staff_id" });
    if (error) toast.error(errorMessage(error));
    else toast.success("Salary structure saved");
  }

  async function saveBank() {
    if (!staff) return;
    const { error } = await createClient().from("staff_bank_details").upsert({ staff_id: staff.id, ...bank });
    if (error) toast.error(errorMessage(error));
    else toast.success("Bank details saved");
  }

  async function addHours() {
    if (!staff) return;
    const { error } = await createClient().from("staff_attendance").upsert({
      institute_id: staff.institute_id,
      staff_id: staff.id,
      attendance_date: hours.date,
      status: hours.status,
      hours: Number(hours.hours || 0),
    }, { onConflict: "staff_id,attendance_date" });
    if (error) toast.error(errorMessage(error));
    else toast.success("Teaching hours saved");
  }

  if (!staff) return <p className="text-sm text-slate-500">Loading staff…</p>;
  const finance = profile && ["super_admin", "admin", "accountant"].includes(profile.role);

  return (
    <div>
      <PageHeader title={staff.full_name} description={`${staff.employee_code} · ${staff.designation}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3 p-5">
          <Field label="Name"><Input value={staff.full_name} onChange={(event) => setStaff({ ...staff, full_name: event.target.value })} /></Field>
          <Field label="Phone"><Input value={staff.phone ?? ""} onChange={(event) => setStaff({ ...staff, phone: event.target.value })} /></Field>
          <Field label="Address"><Input value={staff.address ?? ""} onChange={(event) => setStaff({ ...staff, address: event.target.value })} /></Field>
          <Field label="NIC / passport"><Input value={staff.nic_passport ?? ""} onChange={(event) => setStaff({ ...staff, nic_passport: event.target.value })} /></Field>
          <Field label="Login account">
            <Select value={staff.user_id ?? ""} onChange={(event) => setStaff({ ...staff, user_id: event.target.value || null })}>
              <option value="">Not linked</option>
              {users.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
            </Select>
          </Field>
          <p className="text-sm text-slate-500">Joined {formatDate(staff.joining_date)} · Basic {money(staff.basic_salary)}</p>
          <Button onClick={() => void saveStaff()}>Save profile</Button>
        </Card>
        <div className="space-y-4">
          {finance ? (
            <Card className="space-y-3 p-5">
              <h2 className="font-medium">Salary structure</h2>
              <Select value={structure.salary_type} onChange={(event) => setStructure({ ...structure, salary_type: event.target.value })}>
                <option value="fixed_monthly">Fixed monthly</option>
                <option value="per_class">Per class</option>
                <option value="per_hour">Per hour</option>
                <option value="commission">Commission</option>
              </Select>
              <Field label="Basic amount"><Input value={structure.basic_amount} onChange={(event) => setStructure({ ...structure, basic_amount: event.target.value })} /></Field>
              <Field label="Per class"><Input value={structure.per_class_rate} onChange={(event) => setStructure({ ...structure, per_class_rate: event.target.value })} /></Field>
              <Field label="Per hour"><Input value={structure.per_hour_rate} onChange={(event) => setStructure({ ...structure, per_hour_rate: event.target.value })} /></Field>
              <Field label="Commission %"><Input value={structure.commission_rate} onChange={(event) => setStructure({ ...structure, commission_rate: event.target.value })} /></Field>
              <Button onClick={() => void saveStructure()}>Save structure</Button>
            </Card>
          ) : null}
          {bankVisible ? (
            <Card className="space-y-3 p-5">
              <h2 className="font-medium">Bank details</h2>
              <p className="text-xs text-slate-500">Visible only to Super Admin and Accountant.</p>
              <Input placeholder="Bank" value={bank.bank_name ?? ""} onChange={(event) => setBank({ ...bank, bank_name: event.target.value })} />
              <Input placeholder="Branch" value={bank.bank_branch ?? ""} onChange={(event) => setBank({ ...bank, bank_branch: event.target.value })} />
              <Input placeholder="Account number" value={bank.account_number ?? ""} onChange={(event) => setBank({ ...bank, account_number: event.target.value })} />
              <Button variant="navy" onClick={() => void saveBank()}>Save bank details</Button>
            </Card>
          ) : null}
          <Card className="space-y-3 p-5">
            <h2 className="font-medium">Assigned classes</h2>
            {classes.length === 0 ? <p className="text-sm text-slate-500">No classes assigned. Set this teacher on a class.</p> : classes.map((item) => (
              <p key={item.id} className="text-sm">{item.name} · {dayLabels(item.schedule_days)} · {item.start_time.slice(0, 5)}</p>
            ))}
            <h3 className="pt-2 font-medium">Teaching hours</h3>
            <div className="grid grid-cols-3 gap-2">
              <Input type="date" value={hours.date} onChange={(event) => setHours({ ...hours, date: event.target.value })} />
              <Input type="number" value={hours.hours} onChange={(event) => setHours({ ...hours, hours: event.target.value })} />
              <Select value={hours.status} onChange={(event) => setHours({ ...hours, status: event.target.value })}>
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="absent">Absent</option>
                <option value="excused">Excused</option>
              </Select>
            </div>
            <Button variant="outline" onClick={() => void addHours()}>Save hours</Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
