"use client";

import { useEffect, useState } from "react";
import { Card, PageHeader } from "@/components/ui";
import { formatTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { DAYS } from "@/lib/utils";

type ClassRow = {
  id: string;
  name: string;
  schedule_days: number[];
  start_time: string;
  end_time: string;
  classroom: string | null;
  staff: { full_name: string } | { full_name: string }[] | null;
};

export default function TimetablePage() {
  const [rows, setRows] = useState<ClassRow[]>([]);
  const [mode, setMode] = useState<"week" | "table">("week");

  useEffect(() => {
    void createClient()
      .from("classes")
      .select("id, name, schedule_days, start_time, end_time, classroom, staff(full_name)")
      .eq("is_active", true)
      .is("deleted_at", null)
      .then(({ data }) => setRows((data ?? []) as ClassRow[]));
  }, []);

  const hours = Array.from({ length: 12 }, (_, index) => 7 + index);

  return (
    <div>
      <PageHeader title="Timetable" description="Weekly class times. Saving a class rejects a teacher or room that is already booked.">
        <button className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" onClick={() => setMode(mode === "week" ? "table" : "week")}>
          {mode === "week" ? "Table view" : "Calendar view"}
        </button>
      </PageHeader>
      {mode === "table" ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500"><tr><th className="px-4 py-3">Class</th><th className="px-4 py-3">When</th><th className="px-4 py-3">Room</th><th className="px-4 py-3">Teacher</th></tr></thead>
            <tbody>
              {rows.map((row) => {
                const teacher = Array.isArray(row.staff) ? row.staff[0] : row.staff;
                return (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="px-4 py-3">{row.name}</td>
                    <td className="px-4 py-3">{row.schedule_days.map((day) => DAYS.find((item) => item.id === day)?.label).filter(Boolean).join(", ")} · {formatTime(row.start_time)}–{formatTime(row.end_time)}</td>
                    <td className="px-4 py-3">{row.classroom || "—"}</td>
                    <td className="px-4 py-3">{teacher?.full_name || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      ) : (
        <div className="overflow-x-auto">
          <div className="grid min-w-[900px] grid-cols-[64px_repeat(6,minmax(0,1fr))] gap-2">
            <div />
            {DAYS.slice(0, 6).map((day) => <div key={day.id} className="text-sm font-medium text-slate-500">{day.label}</div>)}
            {hours.map((hour) => (
              <div key={hour} className="contents">
                <div className="pt-2 text-xs text-slate-400">{String(hour).padStart(2, "0")}:00</div>
                {DAYS.slice(0, 6).map((day) => (
                  <div key={`${day.id}-${hour}`} className="min-h-16 rounded-xl bg-white p-1">
                    {rows.filter((row) => row.schedule_days.includes(day.id) && Number(row.start_time.slice(0, 2)) === hour).map((row) => (
                      <div key={row.id} className="mb-1 rounded-lg bg-indigo-50 px-2 py-1 text-xs text-indigo-900">
                        <p className="font-medium">{row.name}</p>
                        <p>{formatTime(row.start_time)} · {row.classroom || "Room"}</p>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
