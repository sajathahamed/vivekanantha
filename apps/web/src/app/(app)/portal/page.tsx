"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, Card, PageHeader } from "@/components/ui";
import { formatDate, money } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

export default function PortalPage() {
  const [children, setChildren] = useState<{ id: string; full_name: string; student_code: string; status: string }[]>([]);
  const [invoices, setInvoices] = useState<{ id: string; invoice_number: string; balance: number; status: string; due_date: string }[]>([]);
  const [attendance, setAttendance] = useState<{ id: string; status: string; session_date: string; class_name: string }[]>([]);

  useEffect(() => {
    const supabase = createClient();
    void (async () => {
      const { data: kids } = await supabase.from("students").select("id, full_name, student_code, status");
      const list = kids ?? [];
      setChildren(list);
      if (!list.length) return;
      const ids = list.map((kid) => kid.id);
      const [invoiceResult, attendanceResult] = await Promise.all([
        supabase.from("invoices").select("id, invoice_number, balance, status, due_date").in("student_id", ids).order("due_date", { ascending: false }),
        supabase.from("attendance_records").select("id, status, class_sessions(session_date, classes(name))").in("student_id", ids).order("created_at", { ascending: false }).limit(20),
      ]);
      setInvoices(invoiceResult.data ?? []);
      setAttendance((attendanceResult.data ?? []).map((row) => {
        const session = Array.isArray(row.class_sessions) ? row.class_sessions[0] : row.class_sessions;
        const course = session ? (Array.isArray(session.classes) ? session.classes[0] : session.classes) : null;
        return { id: row.id, status: row.status, session_date: session?.session_date ?? "", class_name: course?.name ?? "" };
      }));
    })();
  }, []);

  return (
    <div>
      <PageHeader title="Parent portal" description="Attendance, invoices, and receipts for your own children." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <h2 className="font-medium">Children</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {children.map((child) => <li key={child.id}><Link className="text-indigo-700" href={`/students/${child.id}`}>{child.full_name}</Link> · {child.student_code}</li>)}
            {children.length === 0 ? <li className="text-slate-500">No linked children yet. An admin links your parent record to your login.</li> : null}
          </ul>
        </Card>
        <Card className="p-5">
          <h2 className="font-medium">Invoices</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {invoices.map((invoice) => (
              <li key={invoice.id} className="flex items-center justify-between gap-2">
                <Link className="text-indigo-700" href={`/invoices/${invoice.id}`}>{invoice.invoice_number}</Link>
                <span>{money(invoice.balance)}</span>
                <Badge value={invoice.status} />
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-5">
          <h2 className="font-medium">Recent attendance</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {attendance.map((item) => <li key={item.id}>{formatDate(item.session_date)} · {item.class_name} · {item.status}</li>)}
          </ul>
        </Card>
      </div>
    </div>
  );
}
