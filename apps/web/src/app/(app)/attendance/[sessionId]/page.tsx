"use client";

import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Card, Field, Modal, PageHeader, Select, Textarea } from "@/components/ui";
import { fillTemplate, formatDate, formatTime, formatWhen, whatsAppLink } from "@/lib/format";
import { attendancePdf } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

type BoardStudent = {
  student_id: string;
  student_code: string;
  full_name: string;
  photo_url: string | null;
  status: string | null;
  scanned_at: string | null;
  record_id: string | null;
};

type Board = {
  session: { id: string; session_date: string; start_time: string; end_time: string; status: string };
  class_name: string;
  grade: string;
  subject: string;
  teacher: string | null;
  students: BoardStudent[];
  totals: { enrolled: number; present: number; absent: number; excused: number; remaining: number; percentage: number };
};

type ScanResult = {
  duplicate: boolean;
  full_name: string;
  photo_url: string | null;
  status: string;
  student_code: string;
};

export default function SessionPage() {
  const params = useParams<{ sessionId: string }>();
  const [board, setBoard] = useState<Board | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [manualId, setManualId] = useState("");
  const [manualStatus, setManualStatus] = useState("excused");
  const [reason, setReason] = useState("");
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const [audits, setAudits] = useState<{ id: string; previous_status: string | null; new_status: string; reason: string; created_at: string }[]>([]);
  const scannerRef = useRef<{ stop: () => Promise<void> } | null>(null);
  const lock = useRef(false);

  async function load() {
    const supabase = createClient();
    const { data, error } = await supabase.rpc("session_board", { p_session_id: params.sessionId });
    if (error) toast.error(errorMessage(error));
    else setBoard(data as Board);
    const { data: logs } = await supabase
      .from("attendance_audit_logs")
      .select("id, previous_status, new_status, reason, created_at, attendance_records!inner(session_id)")
      .eq("attendance_records.session_id", params.sessionId)
      .order("created_at", { ascending: false })
      .limit(12);
    setAudits((logs ?? []) as typeof audits);
  }

  useEffect(() => {
    void load();
    const supabase = createClient();
    const channel = supabase
      .channel(`attendance-${params.sessionId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "attendance_records", filter: `session_id=eq.${params.sessionId}` }, () => {
        void load();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
      void scannerRef.current?.stop().catch(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.sessionId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { Html5Qrcode } = await import("html5-qrcode");
      if (cancelled) return;
      const scanner = new Html5Qrcode("qr-reader");
      scannerRef.current = scanner;
      try {
        await scanner.start(
          { facingMode: "environment" },
          { fps: 8, qrbox: 220 },
          (text) => {
            void onScan(text);
          },
          () => undefined,
        );
      } catch {
        toast.message("Camera is unavailable. You can still paste a QR value or mark a student manually.");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.sessionId]);

  async function onScan(token: string) {
    if (lock.current || !token.trim()) return;
    lock.current = true;
    const { data, error } = await createClient().rpc("scan_attendance", { p_session_id: params.sessionId, p_token: token.trim() });
    if (error) toast.error(errorMessage(error));
    else {
      const result = data as ScanResult;
      setScan(result);
      if (result.duplicate) toast.warning(`${result.full_name} is already marked ${result.status}`);
      else toast.success(`${result.full_name} marked ${result.status}`);
      await load();
    }
    window.setTimeout(() => {
      lock.current = false;
    }, 1200);
  }

  async function markManual() {
    if (!manualId || reason.trim().length < 3) {
      toast.error("Choose a student and enter a reason");
      return;
    }
    const { error } = await createClient().rpc("mark_attendance", {
      p_session_id: params.sessionId,
      p_student_id: manualId,
      p_status: manualStatus,
      p_reason: reason.trim(),
    });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Attendance updated");
      setReason("");
      await load();
    }
  }

  async function finalize() {
    const { error } = await createClient().rpc("finalize_attendance", { p_session_id: params.sessionId });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Attendance finalized. Students who were not marked are now absent.");
      setConfirmFinalize(false);
      await load();
    }
  }

  async function shareReport(preview: boolean) {
    if (!board) return;
    const supabase = createClient();
    const { data: institute } = await supabase.from("institutes").select("name, address, phone, payment_instructions").limit(1).single();
    const blob = await attendancePdf({
      institute: institute ?? { name: "Smart Tuition Institute" },
      className: board.class_name,
      grade: board.grade,
      subject: board.subject,
      teacher: board.teacher ?? "Unassigned",
      when: `${formatDate(board.session.session_date)} ${formatTime(board.session.start_time)}`,
      totals: {
        enrolled: board.totals.enrolled,
        present: board.totals.present,
        absent: board.totals.absent,
        percentage: board.totals.percentage,
      },
      rows: board.students.map((student) => [
        student.full_name,
        student.student_code,
        student.status ?? "Not marked",
        formatWhen(student.scanned_at),
      ]),
      preview,
    });
    if (preview || !blob) return;
    const { data: template } = await supabase.from("notification_templates").select("body").eq("template_key", "attendance_summary").maybeSingle();
    const message = fillTemplate(template?.body ?? "{{class_name}} Attendance\n\nDate: {{date}}\n\nTotal Students: {{total}}\nPresent: {{present}}\nAbsent: {{absent}}\nAttendance: {{percentage}}%", {
      class_name: board.class_name,
      date: formatDate(board.session.session_date),
      total: board.totals.enrolled,
      present: board.totals.present,
      absent: board.totals.absent,
      percentage: board.totals.percentage,
    });
    const response = await fetch("/api/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, templateKey: "attendance_summary", relatedType: "class_session", relatedId: params.sessionId }),
    });
    const payload = (await response.json()) as { shareUrl?: string; note?: string; delivered?: boolean; error?: string };
    if (payload.shareUrl) window.open(payload.shareUrl, "_blank", "noopener,noreferrer");
    if (navigator.share && blob) {
      const file = new File([blob], "attendance.pdf", { type: "application/pdf" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: board.class_name, text: message, files: [file] }).catch(() => undefined);
      }
    }
    toast.message(payload.delivered ? "WhatsApp message sent to the configured number." : payload.note || payload.error || "Use the opened WhatsApp link to share the summary. Group delivery is manual.");
    void whatsAppLink;
  }

  if (!board) return <p className="text-sm text-slate-500">Loading attendance…</p>;
  const finalized = board.session.status === "finalized";

  return (
    <div>
      <PageHeader title={board.class_name} description={`${formatDate(board.session.session_date)} · ${formatTime(board.session.start_time)}–${formatTime(board.session.end_time)} · ${board.teacher || "No teacher"}`}>
        <Badge value={board.session.status} />
        <Button variant="outline" onClick={() => void shareReport(true)}>Preview PDF</Button>
        <Button variant="outline" onClick={() => void shareReport(false)}>Download and share</Button>
        <Button disabled={finalized} onClick={() => setConfirmFinalize(true)}>Finalize attendance</Button>
      </PageHeader>
      <div className="mb-4 grid gap-3 sm:grid-cols-5">
        {[
          ["Enrolled", board.totals.enrolled],
          ["Present", board.totals.present],
          ["Absent", board.totals.absent],
          ["Remaining", board.totals.remaining],
          ["Attendance", `${board.totals.percentage}%`],
        ].map(([label, value]) => (
          <Card key={String(label)} className="p-4">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-semibold">{value}</p>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <div className="space-y-4">
          <Card className="overflow-hidden p-3">
            <div id="qr-reader" className="overflow-hidden rounded-xl" />
            <Field label="Or paste the QR value">
              <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void onScan((event.currentTarget.elements.namedItem("token") as HTMLInputElement).value); }}>
                <input name="token" className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm" placeholder="TMS1...." />
                <Button type="submit" size="sm">Scan</Button>
              </form>
            </Field>
          </Card>
          {scan ? (
            <Card className={`p-4 ${scan.duplicate ? "border-amber-300" : "border-emerald-300"}`}>
              {scan.photo_url ? <img src={scan.photo_url} alt="" className="mb-3 h-16 w-16 rounded-full object-cover" /> : null}
              <p className="font-medium">{scan.full_name}</p>
              <p className="text-sm text-slate-500">{scan.student_code}</p>
              <p className="mt-2 text-sm">{scan.duplicate ? "Already recorded" : "Attendance saved"} · {scan.status}</p>
            </Card>
          ) : null}
          <Card className="space-y-3 p-4">
            <h2 className="font-medium">Correct a record</h2>
            <Select value={manualId} onChange={(event) => setManualId(event.target.value)}>
              <option value="">Select student</option>
              {board.students.map((student) => <option key={student.student_id} value={student.student_id}>{student.full_name}</option>)}
            </Select>
            <Select value={manualStatus} onChange={(event) => setManualStatus(event.target.value)}>
              <option value="present">Present</option>
              <option value="late">Late</option>
              <option value="excused">Excused</option>
              <option value="absent">Absent</option>
            </Select>
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Reason for this correction" />
            <Button variant="navy" onClick={() => void markManual()}>Save correction</Button>
          </Card>
        </div>
        <Card className="overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Student</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Time</th>
              </tr>
            </thead>
            <tbody>
              {board.students.map((student) => (
                <tr key={student.student_id} className="border-t border-slate-100">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {student.photo_url ? <img src={student.photo_url} alt="" className="h-9 w-9 rounded-full object-cover" /> : <div className="h-9 w-9 rounded-full bg-slate-100" />}
                      <div>
                        <p className="font-medium">{student.full_name}</p>
                        <p className="text-xs text-slate-500">{student.student_code}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">{student.status ? <Badge value={student.status} /> : <span className="text-slate-400">Not marked</span>}</td>
                  <td className="px-4 py-3">{formatWhen(student.scanned_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-slate-100 p-4">
            <h2 className="mb-2 text-sm font-medium">Audit history</h2>
            {audits.length === 0 ? <p className="text-sm text-slate-500">No corrections yet.</p> : (
              <ul className="space-y-1 text-xs text-slate-600">
                {audits.map((audit) => (
                  <li key={audit.id}>{formatWhen(audit.created_at)} · {audit.previous_status ?? "new"} → {audit.new_status} · {audit.reason}</li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>
      <Modal open={confirmFinalize} onOpenChange={setConfirmFinalize} title="Finalize attendance">
        <p className="text-sm leading-6 text-slate-600">
          {board.totals.remaining} students are still unmarked. Finalizing marks only those unmarked students as absent. This does not happen automatically.
        </p>
        <div className="mt-4 flex gap-2">
          <Button variant="danger" onClick={() => void finalize()}>Finalize now</Button>
          <Button variant="outline" onClick={() => setConfirmFinalize(false)}>Keep open</Button>
        </div>
      </Modal>
    </div>
  );
}
