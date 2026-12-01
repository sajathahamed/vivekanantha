"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

type ClassOption = { id: string; name: string; institute_id: string; start_time: string; end_time: string };

export default function AttendancePage() {
  const router = useRouter();
  const [grades, setGrades] = useState<{ id: string; name: string }[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [gradeId, setGradeId] = useState("");
  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void createClient().from("grades").select("id, name").order("level").then(({ data }) => setGrades(data ?? []));
  }, []);

  useEffect(() => {
    if (!gradeId) {
      setClasses([]);
      return;
    }
    void createClient()
      .from("classes")
      .select("id, name, institute_id, start_time, end_time")
      .eq("grade_id", gradeId)
      .eq("is_active", true)
      .order("name")
      .then(({ data }) => setClasses((data ?? []) as ClassOption[]));
  }, [gradeId]);

  async function openSession() {
    const selected = classes.find((item) => item.id === classId);
    if (!selected) {
      toast.error("Select a class");
      return;
    }
    setBusy(true);
    const supabase = createClient();
    const { data: existing, error: findError } = await supabase
      .from("class_sessions")
      .select("id")
      .eq("class_id", selected.id)
      .eq("session_date", date)
      .eq("start_time", selected.start_time)
      .maybeSingle();
    if (findError) {
      setBusy(false);
      toast.error(errorMessage(findError));
      return;
    }
    if (existing?.id) {
      router.push(`/attendance/${existing.id}`);
      return;
    }
    const { data, error } = await supabase
      .from("class_sessions")
      .insert({
        institute_id: selected.institute_id,
        class_id: selected.id,
        session_date: date,
        start_time: selected.start_time,
        end_time: selected.end_time,
        status: "scheduled",
      })
      .select("id")
      .single();
    setBusy(false);
    if (error) toast.error(errorMessage(error));
    else router.push(`/attendance/${data.id}`);
  }

  async function generateWeek() {
    const start = new Date(date);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    const { data, error } = await createClient().rpc("generate_class_sessions", {
      p_from: date,
      p_to: end.toISOString().slice(0, 10),
    });
    if (error) toast.error(errorMessage(error));
    else toast.success(`Created ${data} class sessions for the next 7 days`);
  }

  return (
    <div>
      <PageHeader title="Attendance" description="Choose the class session, then scan each student. Unscanned students stay unmarked until you finalize." />
      <Card className="max-w-xl space-y-4 p-5">
        <Field label="Grade">
          <Select value={gradeId} onChange={(event) => { setGradeId(event.target.value); setClassId(""); }}>
            <option value="">Select grade</option>
            {grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
          </Select>
        </Field>
        <Field label="Class and subject">
          <Select value={classId} onChange={(event) => setClassId(event.target.value)}>
            <option value="">Select class</option>
            {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </Field>
        <Field label="Session date"><Input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void openSession()}>{busy ? "Opening…" : "Open scanner"}</Button>
          <Button variant="outline" onClick={() => void generateWeek()}>Generate this week</Button>
        </div>
      </Card>
    </div>
  );
}
