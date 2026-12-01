"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionProfile } from "@/components/shell";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select } from "@/components/ui";
import { money } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { DAYS, dayLabels, errorMessage } from "@/lib/utils";

type ClassRow = {
  id: string;
  name: string;
  monthly_fee: number;
  schedule_days: number[];
  start_time: string;
  end_time: string;
  classroom: string | null;
  max_capacity: number;
  is_active: boolean;
  grade_id: string;
  subject_id: string;
  teacher_id: string | null;
  grades: { name: string } | { name: string }[] | null;
  subjects: { name: string } | { name: string }[] | null;
  staff: { full_name: string } | { full_name: string }[] | null;
};

const empty = {
  id: "",
  grade_id: "",
  subject_id: "",
  teacher_id: "",
  name: "",
  monthly_fee: "2500",
  start_time: "16:00",
  end_time: "17:30",
  classroom: "",
  max_capacity: "40",
  days: [1, 3, 5] as number[],
  is_active: true,
};

export default function ClassesPage() {
  const profile = useSessionProfile();
  const [rows, setRows] = useState<ClassRow[]>([]);
  const [grades, setGrades] = useState<{ id: string; name: string }[]>([]);
  const [subjects, setSubjects] = useState<{ id: string; name: string }[]>([]);
  const [teachers, setTeachers] = useState<{ id: string; full_name: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const canEdit = profile && ["super_admin", "admin"].includes(profile.role);

  async function load() {
    const supabase = createClient();
    const [classResult, gradeResult, subjectResult, teacherResult] = await Promise.all([
      supabase.from("classes").select("*, grades(name), subjects(name), staff(full_name)").is("deleted_at", null).order("name"),
      supabase.from("grades").select("id, name").order("level"),
      supabase.from("subjects").select("id, name").order("name"),
      supabase.from("staff").select("id, full_name").eq("category", "teacher").is("deleted_at", null).order("full_name"),
    ]);
    if (classResult.error) toast.error(errorMessage(classResult.error));
    setRows((classResult.data ?? []) as ClassRow[]);
    setGrades(gradeResult.data ?? []);
    setSubjects(subjectResult.data ?? []);
    setTeachers(teacherResult.data ?? []);
  }

  useEffect(() => {
    void load();
  }, []);

  function nameFor(gradeId: string, subjectId: string) {
    const grade = grades.find((item) => item.id === gradeId)?.name ?? "";
    const subject = subjects.find((item) => item.id === subjectId)?.name ?? "";
    return [grade, subject].filter(Boolean).join(" ");
  }

  async function save() {
    if (!profile) return;
    if (!form.grade_id || !form.subject_id) {
      toast.error("Select a grade and a subject");
      return;
    }
    if (!form.days.length) {
      toast.error("Select at least one day");
      return;
    }
    setSaving(true);
    const payload = {
      institute_id: profile.institute_id,
      grade_id: form.grade_id,
      subject_id: form.subject_id,
      teacher_id: form.teacher_id || null,
      name: form.name || nameFor(form.grade_id, form.subject_id),
      monthly_fee: Number(form.monthly_fee || 0),
      schedule_days: form.days,
      start_time: form.start_time,
      end_time: form.end_time,
      classroom: form.classroom || null,
      max_capacity: Number(form.max_capacity || 40),
      is_active: form.is_active,
    };
    const supabase = createClient();
    const result = form.id
      ? await supabase.from("classes").update(payload).eq("id", form.id)
      : await supabase.from("classes").insert(payload);
    setSaving(false);
    if (result.error) toast.error(errorMessage(result.error));
    else {
      toast.success(form.id ? "Class updated" : "Class created");
      setOpen(false);
      setForm(empty);
      await load();
    }
  }

  async function provision() {
    const { data, error } = await createClient().rpc("provision_standard_classes");
    if (error) toast.error(errorMessage(error));
    else {
      toast.success(`Created ${data} classes for Grades 1–11`);
      await load();
    }
  }

  async function deactivate(id: string) {
    const { error } = await createClient().from("classes").update({ deleted_at: new Date().toISOString(), is_active: false }).eq("id", id);
    if (error) toast.error(errorMessage(error));
    else await load();
  }

  function relName(value: { name: string } | { name: string }[] | { full_name: string } | { full_name: string }[] | null, key: "name" | "full_name") {
    const row = Array.isArray(value) ? value[0] : value;
    return row ? String(row[key as keyof typeof row]) : "—";
  }

  return (
    <div>
      <PageHeader title="Classes" description="Each class is a grade and subject with its own fee, teacher, and schedule.">
        {canEdit ? <Button variant="outline" onClick={() => void provision()}>Provision Grades 1–11</Button> : null}
        {canEdit ? <Button onClick={() => { setForm(empty); setOpen(true); }}>Create class</Button> : null}
      </PageHeader>
      {rows.length === 0 ? <Empty title="No classes yet" body="Provision the standard Grade 1–11 subject list, or create a class yourself." /> : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Class</th>
                <th className="px-4 py-3 font-medium">Teacher</th>
                <th className="px-4 py-3 font-medium">Schedule</th>
                <th className="px-4 py-3 font-medium">Fee</th>
                <th className="px-4 py-3 font-medium">Capacity</th>
                <th className="px-4 py-3 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-slate-100">
                  <td className="px-4 py-3">
                    <p className="font-medium">{row.name}</p>
                    <p className="text-xs text-slate-500">{relName(row.grades, "name")} · {relName(row.subjects, "name")} · {row.classroom || "No room"}</p>
                  </td>
                  <td className="px-4 py-3">{relName(row.staff, "full_name")}</td>
                  <td className="px-4 py-3">{dayLabels(row.schedule_days)} · {row.start_time.slice(0, 5)}–{row.end_time.slice(0, 5)}</td>
                  <td className="px-4 py-3">{money(row.monthly_fee)}</td>
                  <td className="px-4 py-3">{row.max_capacity}</td>
                  <td className="px-4 py-3 text-right">
                    <Badge value={row.is_active ? "active" : "inactive"} />
                    {canEdit ? (
                      <button className="ml-3 text-indigo-700" onClick={() => {
                        setForm({
                          id: row.id,
                          grade_id: row.grade_id,
                          subject_id: row.subject_id,
                          teacher_id: row.teacher_id ?? "",
                          name: row.name,
                          monthly_fee: String(row.monthly_fee),
                          start_time: row.start_time.slice(0, 5),
                          end_time: row.end_time.slice(0, 5),
                          classroom: row.classroom ?? "",
                          max_capacity: String(row.max_capacity),
                          days: row.schedule_days,
                          is_active: row.is_active,
                        });
                        setOpen(true);
                      }}>Edit</button>
                    ) : null}
                    {canEdit ? <button className="ml-3 text-red-600" onClick={() => void deactivate(row.id)}>Archive</button> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={open} onOpenChange={setOpen} title={form.id ? "Edit class" : "Create class"}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Grade"><Select value={form.grade_id} onChange={(event) => setForm({ ...form, grade_id: event.target.value })}><option value="">Select</option>{grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}</Select></Field>
          <Field label="Subject"><Select value={form.subject_id} onChange={(event) => setForm({ ...form, subject_id: event.target.value })}><option value="">Select</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</Select></Field>
          <Field label="Class name"><Input value={form.name} placeholder="Filled from grade and subject if blank" onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
          <Field label="Teacher"><Select value={form.teacher_id} onChange={(event) => setForm({ ...form, teacher_id: event.target.value })}><option value="">Unassigned</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.full_name}</option>)}</Select></Field>
          <Field label="Monthly fee"><Input type="number" min="0" value={form.monthly_fee} onChange={(event) => setForm({ ...form, monthly_fee: event.target.value })} /></Field>
          <Field label="Capacity"><Input type="number" min="1" value={form.max_capacity} onChange={(event) => setForm({ ...form, max_capacity: event.target.value })} /></Field>
          <Field label="Start"><Input type="time" value={form.start_time} onChange={(event) => setForm({ ...form, start_time: event.target.value })} /></Field>
          <Field label="End"><Input type="time" value={form.end_time} onChange={(event) => setForm({ ...form, end_time: event.target.value })} /></Field>
          <Field label="Classroom"><Input value={form.classroom} onChange={(event) => setForm({ ...form, classroom: event.target.value })} /></Field>
          <Field label="Status"><Select value={form.is_active ? "active" : "inactive"} onChange={(event) => setForm({ ...form, is_active: event.target.value === "active" })}><option value="active">Active</option><option value="inactive">Inactive</option></Select></Field>
          <div className="md:col-span-2">
            <p className="mb-2 text-sm font-medium">Days</p>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((day) => (
                <button
                  type="button"
                  key={day.id}
                  className={`rounded-full px-3 py-1 text-sm ${form.days.includes(day.id) ? "bg-indigo-600 text-white" : "bg-slate-100"}`}
                  onClick={() => setForm({ ...form, days: form.days.includes(day.id) ? form.days.filter((item) => item !== day.id) : [...form.days, day.id] })}
                >{day.label}</button>
              ))}
            </div>
          </div>
          <Button disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save class"}</Button>
        </div>
      </Modal>
    </div>
  );
}
