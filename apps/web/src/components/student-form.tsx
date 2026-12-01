"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { z } from "zod";
import { useSessionProfile } from "@/components/shell";
import { Button, Field, Input, PageHeader, Select } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

const schema = z.object({
  full_name: z.string().trim().min(2, "Enter the student name"),
  date_of_birth: z.string().optional(),
  gender: z.enum(["male", "female", "other", "unspecified"]),
  grade_id: z.string().uuid("Select a grade"),
  school: z.string().optional(),
  parent_name: z.string().trim().min(2, "Enter the parent or guardian name"),
  parent_phone: z.string().trim().min(9, "Enter a parent contact number"),
  whatsapp_number: z.string().optional(),
  address: z.string().optional(),
  emergency_contact_name: z.string().optional(),
  emergency_contact_phone: z.string().optional(),
  enrollment_date: z.string().min(1, "Enrollment date is required"),
  status: z.enum(["active", "inactive"]),
});

type Grade = { id: string; name: string };

export function StudentForm({
  studentId,
  initial,
}: {
  studentId?: string;
  initial?: z.infer<typeof schema> & { parent_id?: string | null };
}) {
  const router = useRouter();
  const profile = useSessionProfile();
  const [grades, setGrades] = useState<Grade[]>([]);
  const [values, setValues] = useState<z.infer<typeof schema>>(
    initial ?? {
      full_name: "",
      date_of_birth: "",
      gender: "unspecified",
      grade_id: "",
      school: "",
      parent_name: "",
      parent_phone: "",
      whatsapp_number: "",
      address: "",
      emergency_contact_name: "",
      emergency_contact_phone: "",
      enrollment_date: new Date().toISOString().slice(0, 10),
      status: "active",
    },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void createClient()
      .from("grades")
      .select("id, name")
      .order("level")
      .then(({ data }) => setGrades((data ?? []) as Grade[]));
  }, []);

  function set<K extends keyof z.infer<typeof schema>>(key: K, value: z.infer<typeof schema>[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      parsed.error.issues.forEach((issue) => {
        next[String(issue.path[0])] = issue.message;
      });
      setErrors(next);
      return;
    }
    if (!profile) return;
    setSaving(true);
    setErrors({});
    const supabase = createClient();
    try {
      let parentId = initial?.parent_id ?? null;
      if (parentId) {
        const { error } = await supabase
          .from("parents")
          .update({
            full_name: parsed.data.parent_name,
            phone: parsed.data.parent_phone,
            whatsapp_number: parsed.data.whatsapp_number || parsed.data.parent_phone,
            address: parsed.data.address || null,
          })
          .eq("id", parentId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from("parents")
          .insert({
            institute_id: profile.institute_id,
            full_name: parsed.data.parent_name,
            phone: parsed.data.parent_phone,
            whatsapp_number: parsed.data.whatsapp_number || parsed.data.parent_phone,
            address: parsed.data.address || null,
          })
          .select("id")
          .single();
        if (error) throw error;
        parentId = data.id;
      }

      const payload = {
        institute_id: profile.institute_id,
        full_name: parsed.data.full_name,
        date_of_birth: parsed.data.date_of_birth || null,
        gender: parsed.data.gender,
        grade_id: parsed.data.grade_id,
        school: parsed.data.school || null,
        address: parsed.data.address || null,
        emergency_contact_name: parsed.data.emergency_contact_name || null,
        emergency_contact_phone: parsed.data.emergency_contact_phone || null,
        parent_id: parentId,
        enrollment_date: parsed.data.enrollment_date,
        status: parsed.data.status,
      };

      const studentResult = studentId
        ? await supabase.from("students").update(payload).eq("id", studentId).select("id").single()
        : await supabase.from("students").insert(payload).select("id").single();
      if (studentResult.error) throw studentResult.error;
      const id = studentResult.data.id as string;

      if (photo) {
        const path = `${profile.institute_id}/students/${id}`;
        const upload = await supabase.storage.from("media").upload(path, photo, { upsert: true, contentType: photo.type });
        if (upload.error) throw upload.error;
        const url = supabase.storage.from("media").getPublicUrl(path).data.publicUrl;
        const { error } = await supabase.from("students").update({ photo_url: `${url}?v=${Date.now()}` }).eq("id", id);
        if (error) throw error;
      }

      toast.success(studentId ? "Student updated" : "Student added");
      router.push(`/students/${id}`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader title={studentId ? "Edit student" : "Add student"} description="Student ID and QR code are created automatically." />
      <div className="grid max-w-3xl gap-4 rounded-2xl border border-slate-200 bg-white p-5 md:grid-cols-2">
        <Field label="Full name" error={errors.full_name}><Input value={values.full_name} onChange={(event) => set("full_name", event.target.value)} /></Field>
        <Field label="Date of birth" error={errors.date_of_birth}><Input type="date" value={values.date_of_birth} onChange={(event) => set("date_of_birth", event.target.value)} /></Field>
        <Field label="Gender" error={errors.gender}>
          <Select value={values.gender} onChange={(event) => set("gender", event.target.value as z.infer<typeof schema>["gender"])}>
            <option value="unspecified">Unspecified</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
          </Select>
        </Field>
        <Field label="Grade" error={errors.grade_id}>
          <Select value={values.grade_id} onChange={(event) => set("grade_id", event.target.value)}>
            <option value="">Select grade</option>
            {grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
          </Select>
        </Field>
        <Field label="School"><Input value={values.school} onChange={(event) => set("school", event.target.value)} /></Field>
        <Field label="Enrollment date" error={errors.enrollment_date}><Input type="date" value={values.enrollment_date} onChange={(event) => set("enrollment_date", event.target.value)} /></Field>
        <Field label="Parent / guardian" error={errors.parent_name}><Input value={values.parent_name} onChange={(event) => set("parent_name", event.target.value)} /></Field>
        <Field label="Parent contact" error={errors.parent_phone}><Input value={values.parent_phone} onChange={(event) => set("parent_phone", event.target.value)} /></Field>
        <Field label="WhatsApp number"><Input value={values.whatsapp_number} onChange={(event) => set("whatsapp_number", event.target.value)} /></Field>
        <Field label="Status">
          <Select value={values.status} onChange={(event) => set("status", event.target.value as "active" | "inactive")}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </Field>
        <div className="md:col-span-2">
          <Field label="Address"><Input value={values.address} onChange={(event) => set("address", event.target.value)} /></Field>
        </div>
        <Field label="Emergency contact"><Input value={values.emergency_contact_name} onChange={(event) => set("emergency_contact_name", event.target.value)} /></Field>
        <Field label="Emergency phone"><Input value={values.emergency_contact_phone} onChange={(event) => set("emergency_contact_phone", event.target.value)} /></Field>
        <Field label="Profile photo"><Input type="file" accept="image/*" onChange={(event) => setPhoto(event.target.files?.[0] ?? null)} /></Field>
        <div className="md:col-span-2">
          <Button disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save student"}</Button>
        </div>
      </div>
    </div>
  );
}
