"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Empty, Input, PageHeader } from "@/components/ui";
import { downloadExcel } from "@/lib/excel";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

type StudentRow = {
  id: string;
  student_code: string;
  full_name: string;
  status: string;
  school: string | null;
  enrollment_date: string;
  grades: { name: string } | { name: string }[] | null;
  parents: { full_name: string; phone: string } | { full_name: string; phone: string }[] | null;
};

function rel<T>(value: T | T[] | null) {
  return Array.isArray(value) ? value[0] ?? null : value;
}

export default function StudentsPage() {
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  async function load(search = query) {
    setLoading(true);
    const supabase = createClient();
    let request = supabase
      .from("students")
      .select("id, student_code, full_name, status, school, enrollment_date, grades(name), parents(full_name, phone)")
      .is("deleted_at", null)
      .order("full_name");
    if (search.trim()) request = request.or(`full_name.ilike.%${search.trim()}%,student_code.ilike.%${search.trim()}%`);
    const { data, error } = await request;
    if (error) toast.error(errorMessage(error));
    setRows((data ?? []) as StudentRow[]);
    setLoading(false);
  }

  useEffect(() => {
    void load("");
    // initial load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <PageHeader title="Students" description="A student can be enrolled in more than one subject.">
        <Button variant="outline" onClick={() => downloadExcel("students.xls", rows.map((row) => ({
          ID: row.student_code,
          Name: row.full_name,
          Grade: rel(row.grades)?.name ?? "",
          Parent: rel(row.parents)?.full_name ?? "",
          Phone: rel(row.parents)?.phone ?? "",
          Status: row.status,
        })))}>Download list</Button>
        <Link href="/students/new" className="inline-flex h-10 items-center rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white">Add student</Link>
      </PageHeader>
      <div className="mb-4 flex gap-2">
        <Input placeholder="Search name or student ID" value={query} onChange={(event) => setQuery(event.target.value)} />
        <Button variant="navy" onClick={() => void load()}>Search</Button>
      </div>
      {loading ? <p className="text-sm text-slate-500">Loading students…</p> : null}
      {!loading && rows.length === 0 ? <Empty title="No students yet" body="Add a student and then enroll them in one or more classes." /> : null}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Student</th>
              <th className="px-4 py-3 font-medium">Grade</th>
              <th className="px-4 py-3 font-medium">Parent</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-slate-100">
                <td className="px-4 py-3">
                  <Link href={`/students/${row.id}`} className="font-medium text-indigo-700">{row.full_name}</Link>
                  <p className="text-xs text-slate-500">{row.student_code}</p>
                </td>
                <td className="px-4 py-3">{rel(row.grades)?.name ?? "—"}</td>
                <td className="px-4 py-3">
                  {rel(row.parents)?.full_name ?? "—"}
                  <p className="text-xs text-slate-500">{rel(row.parents)?.phone}</p>
                </td>
                <td className="px-4 py-3"><Badge value={row.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
