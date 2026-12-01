"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { StudentForm } from "@/components/student-form";
import { createClient } from "@/lib/supabase/client";
import { one } from "@/lib/utils";

export default function EditStudentPage() {
  const params = useParams<{ id: string }>();
  const [initial, setInitial] = useState<{
    full_name: string;
    date_of_birth: string;
    gender: "male" | "female" | "other" | "unspecified";
    grade_id: string;
    school: string;
    parent_name: string;
    parent_phone: string;
    whatsapp_number: string;
    address: string;
    emergency_contact_name: string;
    emergency_contact_phone: string;
    enrollment_date: string;
    status: "active" | "inactive";
    parent_id?: string | null;
  } | null>(null);

  useEffect(() => {
    void createClient()
      .from("students")
      .select("*, parents(id, full_name, phone, whatsapp_number, address)")
      .eq("id", params.id)
      .single()
      .then(({ data }) => {
        if (!data) return;
        const parent = one(data.parents as { id: string; full_name: string; phone: string; whatsapp_number: string | null; address: string | null } | { id: string; full_name: string; phone: string; whatsapp_number: string | null; address: string | null }[] | null);
        setInitial({
          full_name: data.full_name,
          date_of_birth: data.date_of_birth ?? "",
          gender: data.gender,
          grade_id: data.grade_id ?? "",
          school: data.school ?? "",
          parent_name: parent?.full_name ?? "",
          parent_phone: parent?.phone ?? "",
          whatsapp_number: parent?.whatsapp_number ?? "",
          address: data.address ?? parent?.address ?? "",
          emergency_contact_name: data.emergency_contact_name ?? "",
          emergency_contact_phone: data.emergency_contact_phone ?? "",
          enrollment_date: data.enrollment_date,
          status: data.status,
          parent_id: parent?.id,
        });
      });
  }, [params.id]);

  if (!initial) return <p className="text-sm text-slate-500">Loading student…</p>;
  return <StudentForm studentId={params.id} initial={initial} />;
}
