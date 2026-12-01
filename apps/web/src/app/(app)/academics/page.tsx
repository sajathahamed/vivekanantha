"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionProfile } from "@/components/shell";
import { Button, Card, Field, Input, PageHeader } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

export default function AcademicsPage() {
  const profile = useSessionProfile();
  const [grades, setGrades] = useState<{ id: string; name: string; level: number }[]>([]);
  const [subjects, setSubjects] = useState<{ id: string; name: string; code: string | null }[]>([]);
  const [level, setLevel] = useState("");
  const [subject, setSubject] = useState("");
  const [code, setCode] = useState("");

  async function load() {
    const supabase = createClient();
    const [gradeResult, subjectResult] = await Promise.all([
      supabase.from("grades").select("id, name, level").order("level"),
      supabase.from("subjects").select("id, name, code").order("name"),
    ]);
    setGrades(gradeResult.data ?? []);
    setSubjects(subjectResult.data ?? []);
  }

  useEffect(() => {
    void load();
  }, []);

  async function addGrade() {
    if (!profile || !level) return;
    const { error } = await createClient().from("grades").insert({
      institute_id: profile.institute_id,
      level: Number(level),
      name: `Grade ${level}`,
    });
    if (error) toast.error(errorMessage(error));
    else {
      setLevel("");
      toast.success("Grade added");
      await load();
    }
  }

  async function addSubject() {
    if (!profile || subject.trim().length < 2) {
      toast.error("Enter a subject name");
      return;
    }
    const { error } = await createClient().from("subjects").insert({
      institute_id: profile.institute_id,
      name: subject.trim(),
      code: code.trim() || null,
    });
    if (error) toast.error(errorMessage(error));
    else {
      setSubject("");
      setCode("");
      toast.success("Subject added");
      await load();
    }
  }

  return (
    <div>
      <PageHeader title="Grades and subjects" description="Grades 1–11 are ready. Add more subjects at any time." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-medium">Grades</h2>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {grades.map((grade) => <li key={grade.id} className="py-2">{grade.name}</li>)}
          </ul>
          <div className="mt-4 flex gap-2">
            <Input type="number" min="1" placeholder="Level" value={level} onChange={(event) => setLevel(event.target.value)} />
            <Button onClick={() => void addGrade()}>Add</Button>
          </div>
        </Card>
        <Card className="p-5">
          <h2 className="font-medium">Subjects</h2>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {subjects.map((item) => <li key={item.id} className="py-2">{item.name} <span className="text-slate-400">{item.code}</span></li>)}
          </ul>
          <div className="mt-4 grid gap-2">
            <Field label="Subject name"><Input value={subject} onChange={(event) => setSubject(event.target.value)} /></Field>
            <Field label="Code"><Input value={code} onChange={(event) => setCode(event.target.value)} /></Field>
            <Button onClick={() => void addSubject()}>Add subject</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
