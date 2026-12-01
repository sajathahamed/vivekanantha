"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { useSessionProfile } from "@/components/shell";
import { Card, PageHeader, Stat } from "@/components/ui";
import { money } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

type Summary = {
  students: number;
  active_students: number;
  classes: number;
  subjects: number;
  teachers: number;
  staff: number;
  today_present: number;
  today_enrolled: number;
  monthly_income: number;
  monthly_outstanding: number;
  monthly_salary: number;
  total_collected: number;
  pending_invoices: number;
  currency: string;
};

type Charts = {
  income_expense: { label: string; income: number; expenses: number }[];
  enrollment: { label: string; students: number }[];
  attendance: { label: string; present: number; absent: number }[];
  subjects: { subject: string; students: number }[];
  payments: { paid: number; partial: number; unpaid: number; overdue: number };
};

const COLORS = ["#4f46e5", "#0b1f3a", "#059669", "#dc2626", "#d97706"];

export default function DashboardPage() {
  const profile = useSessionProfile();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [charts, setCharts] = useState<Charts | null>(null);

  useEffect(() => {
    if (!profile) return;
    const supabase = createClient();
    void (async () => {
      if (["super_admin", "admin", "accountant"].includes(profile.role)) {
        await supabase.rpc("refresh_overdue_invoices");
      }
      const [summaryResult, chartResult] = await Promise.all([
        supabase.rpc("dashboard_summary"),
        supabase.rpc("dashboard_charts"),
      ]);
      if (summaryResult.error) toast.error(errorMessage(summaryResult.error));
      else setSummary(summaryResult.data as Summary);
      if (!chartResult.error) setCharts(chartResult.data as Charts);
    })();
  }, [profile]);

  const currency = summary?.currency || "LKR";
  const actions = [
    ["/students/new", "Add student"],
    ["/classes", "Create class"],
    ["/attendance", "Record attendance"],
    ["/fees", "Collect payment"],
    ["/invoices", "Generate invoice"],
    ["/staff", "Add teacher"],
  ];

  return (
    <div>
      <PageHeader title="Dashboard" description="Today’s attendance, collections, and class activity." />
      <div className="mb-6 flex flex-wrap gap-2">
        {actions.map(([href, label]) => (
          <Link key={href} href={href} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm hover:border-indigo-300">
            {label}
          </Link>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total students" value={String(summary?.students ?? "—")} />
        <Stat label="Active students" value={String(summary?.active_students ?? "—")} />
        <Stat label="Classes" value={String(summary?.classes ?? "—")} />
        <Stat label="Subjects" value={String(summary?.subjects ?? "—")} />
        <Stat label="Teachers" value={String(summary?.teachers ?? "—")} />
        <Stat label="Staff" value={String(summary?.staff ?? "—")} />
        <Stat
          label="Today's attendance"
          value={summary ? `${summary.today_present}/${summary.today_enrolled}` : "—"}
          hint="Present or late among today's session enrollments"
        />
        <Stat label="Monthly income" value={summary ? money(summary.monthly_income, currency) : "—"} />
        <Stat label="Outstanding this month" value={summary ? money(summary.monthly_outstanding, currency) : "—"} />
        <Stat label="Salary expenses" value={summary ? money(summary.monthly_salary, currency) : "—"} />
        <Stat label="Total collected" value={summary ? money(summary.total_collected, currency) : "—"} />
        <Stat label="Pending invoices" value={String(summary?.pending_invoices ?? "—")} />
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-4 font-medium">Income and salary expenses</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.income_expense ?? []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="income" fill="#4f46e5" radius={4} />
                <Bar dataKey="expenses" fill="#0b1f3a" radius={4} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-4">
          <h2 className="mb-4 font-medium">Enrollment growth</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts?.enrollment ?? []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
                <Tooltip />
                <Line type="monotone" dataKey="students" stroke="#4f46e5" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-4">
          <h2 className="mb-4 font-medium">Attendance, last 14 days</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.attendance ?? []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="present" fill="#059669" radius={4} />
                <Bar dataKey="absent" fill="#dc2626" radius={4} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-4">
          <h2 className="mb-4 font-medium">Subject enrollment and invoice status</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={charts?.subjects ?? []} dataKey="students" nameKey="subject" outerRadius={80}>
                    {(charts?.subjects ?? []).map((entry, index) => (
                      <Cell key={entry.subject} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-2 text-sm">
              <li>Paid invoices: {charts?.payments?.paid ?? 0}</li>
              <li>Partially paid: {charts?.payments?.partial ?? 0}</li>
              <li>Unpaid: {charts?.payments?.unpaid ?? 0}</li>
              <li className="text-red-600">Overdue: {charts?.payments?.overdue ?? 0}</li>
            </ul>
          </div>
        </Card>
      </div>
    </div>
  );
}
