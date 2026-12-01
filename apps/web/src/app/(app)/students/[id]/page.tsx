"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select } from "@/components/ui";
import { formatDate, formatWhen, money } from "@/lib/format";
import { studentPdf } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/client";
import { dayLabels, errorMessage, one } from "@/lib/utils";

type Student = {
  id: string;
  institute_id: string;
  student_code: string;
  full_name: string;
  photo_url: string | null;
  date_of_birth: string | null;
  gender: string;
  school: string | null;
  address: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  enrollment_date: string;
  status: string;
  grades: { name: string } | { name: string }[] | null;
  parents: { full_name: string; phone: string; whatsapp_number: string | null } | { full_name: string; phone: string; whatsapp_number: string | null }[] | null;
  student_qr_tokens: { token: string } | { token: string }[] | null;
};

type Enrollment = {
  id: string;
  status: string;
  custom_monthly_fee: number | null;
  enrolled_on: string;
  classes: {
    id: string;
    name: string;
    monthly_fee: number;
    start_time: string;
    end_time: string;
    schedule_days: number[];
    classroom: string | null;
  } | null;
};

type ClassOption = { id: string; name: string; monthly_fee: number };
type Attendance = { id: string; status: string; scanned_at: string | null; class_sessions: { session_date: string; classes: { name: string } | null } | null };
type Invoice = { id: string; invoice_number: string; period_month: string; status: string; total_amount: number; balance: number };

export default function StudentDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [student, setStudent] = useState<Student | null>(null);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [qrUrl, setQrUrl] = useState("");
  const [open, setOpen] = useState(false);
  const [classId, setClassId] = useState("");
  const [customFee, setCustomFee] = useState("");
  const [currency, setCurrency] = useState("LKR");
  const [institute, setInstitute] = useState({ name: "Smart Tuition Institute", address: "", phone: "", payment_instructions: "" });

  async function load() {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("students")
      .select("*, grades(name), parents(full_name, phone, whatsapp_number), student_qr_tokens(token)")
      .eq("id", params.id)
      .single();
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    const row = data as Student;
    setStudent(row);
    const token = one(row.student_qr_tokens)?.token;
    if (token) setQrUrl(await QRCode.toDataURL(`TMS1.${token}`, { margin: 1, width: 280 }));

    const [enrollmentResult, classResult, attendanceResult, invoiceResult, settings] = await Promise.all([
      supabase.from("student_enrollments").select("id, status, custom_monthly_fee, enrolled_on, classes(id, name, monthly_fee, start_time, end_time, schedule_days, classroom)").eq("student_id", params.id).order("enrolled_on", { ascending: false }),
      supabase.from("classes").select("id, name, monthly_fee").eq("is_active", true).order("name"),
      supabase.from("attendance_records").select("id, status, scanned_at, class_sessions(session_date, classes(name))").eq("student_id", params.id).order("created_at", { ascending: false }).limit(20),
      supabase.from("invoices").select("id, invoice_number, period_month, status, total_amount, balance").eq("student_id", params.id).order("period_month", { ascending: false }),
      supabase.from("institutes").select("name, address, phone, payment_instructions, currency").eq("id", row.institute_id).single(),
    ]);
    setEnrollments(((enrollmentResult.data ?? []) as unknown as Enrollment[]).map((item) => ({
      ...item,
      classes: Array.isArray(item.classes) ? item.classes[0] ?? null : item.classes,
    })));
    setClasses((classResult.data ?? []) as ClassOption[]);
    setAttendance((attendanceResult.data ?? []) as unknown as Attendance[]);
    setInvoices((invoiceResult.data ?? []) as Invoice[]);
    if (settings.data) {
      setInstitute(settings.data);
      setCurrency(settings.data.currency || "LKR");
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  async function enroll() {
    if (!student || !classId) return;
    const supabase = createClient();
    const { error } = await supabase.from("student_enrollments").insert({
      institute_id: student.institute_id,
      student_id: student.id,
      class_id: classId,
      custom_monthly_fee: customFee ? Number(customFee) : null,
    });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Enrollment saved");
      setOpen(false);
      setClassId("");
      setCustomFee("");
      await load();
    }
  }

  async function withdraw(id: string) {
    const { error } = await createClient().from("student_enrollments").update({ status: "withdrawn", withdrawn_on: new Date().toISOString().slice(0, 10) }).eq("id", id);
    if (error) toast.error(errorMessage(error));
    else await load();
  }

  async function archive() {
    if (!student || !confirm("Archive this student and withdraw active enrollments?")) return;
    const { error } = await createClient().rpc("archive_student", { p_student_id: student.id });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Student archived");
      router.push("/students");
    }
  }

  async function rotate() {
    if (!student) return;
    const { data, error } = await createClient().rpc("rotate_student_qr", { p_student_id: student.id });
    if (error) toast.error(errorMessage(error));
    else {
      setQrUrl(await QRCode.toDataURL(`TMS1.${data as string}`, { margin: 1, width: 280 }));
      toast.success("QR code rotated. Previous codes no longer work.");
    }
  }

  async function profilePdf() {
    if (!student) return;
    const parent = one(student.parents);
    const grade = one(student.grades);
    await studentPdf({
      institute,
      preview: false,
      student: {
        Name: student.full_name,
        "Student ID": student.student_code,
        Grade: grade?.name ?? "",
        School: student.school ?? "",
        Parent: parent?.full_name ?? "",
        Phone: parent?.phone ?? "",
        Status: student.status,
      },
      rows: enrollments.map((item) => [
        item.classes?.name ?? "Class",
        money(item.custom_monthly_fee ?? item.classes?.monthly_fee ?? 0, currency),
        item.status,
      ]),
    });
  }

  if (!student) return <p className="text-sm text-slate-500">Loading student…</p>;
  const parent = one(student.parents);
  const outstanding = invoices.reduce((sum, invoice) => sum + Number(invoice.balance || 0), 0);

  return (
    <div>
      <PageHeader title={student.full_name} description={student.student_code}>
        <Button variant="outline" onClick={() => void profilePdf()}>Profile PDF</Button>
        <Link href={`/students/${student.id}/edit`} className="inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm">Edit</Link>
        <Button variant="danger" onClick={() => void archive()}>Archive</Button>
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card className="p-5 text-center">
          {student.photo_url ? <img src={student.photo_url} alt="" className="mx-auto h-28 w-28 rounded-full object-cover" /> : <div className="mx-auto grid h-28 w-28 place-items-center rounded-full bg-slate-100 text-slate-400">No photo</div>}
          <Badge value={student.status} />
          {qrUrl ? <img src={qrUrl} alt="Student attendance QR code" className="mx-auto mt-4 h-44 w-44" /> : null}
          <p className="mt-2 text-xs text-slate-500">QR contains a random token, not personal details.</p>
          <Button className="mt-3" variant="outline" size="sm" onClick={() => void rotate()}>Rotate QR</Button>
        </Card>
        <div className="grid gap-4">
          <Card className="grid gap-3 p-5 sm:grid-cols-2">
            <Info label="Grade" value={one(student.grades)?.name} />
            <Info label="School" value={student.school} />
            <Info label="Date of birth" value={formatDate(student.date_of_birth)} />
            <Info label="Gender" value={student.gender} />
            <Info label="Parent" value={parent?.full_name} />
            <Info label="Parent phone" value={parent?.phone} />
            <Info label="WhatsApp" value={parent?.whatsapp_number} />
            <Info label="Enrolled" value={formatDate(student.enrollment_date)} />
            <Info label="Address" value={student.address} />
            <Info label="Emergency" value={[student.emergency_contact_name, student.emergency_contact_phone].filter(Boolean).join(" · ")} />
            <Info label="Outstanding" value={money(outstanding, currency)} />
          </Card>
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-medium">Enrollments</h2>
              <Button size="sm" onClick={() => setOpen(true)}>Add class</Button>
            </div>
            {enrollments.length === 0 ? <Empty title="No classes yet" body="Enroll this student in any number of subjects." /> : (
              <ul className="divide-y divide-slate-100">
                {enrollments.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div>
                      <p className="font-medium">{item.classes?.name}</p>
                      <p className="text-slate-500">{dayLabels(item.classes?.schedule_days)} · {item.classes?.classroom || "No room"} · {money(item.custom_monthly_fee ?? item.classes?.monthly_fee ?? 0, currency)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge value={item.status} />
                      {item.status === "active" ? <Button size="sm" variant="outline" onClick={() => void withdraw(item.id)}>Withdraw</Button> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 font-medium">Attendance history</h2>
            {attendance.length === 0 ? <p className="text-sm text-slate-500">No attendance records yet.</p> : (
              <ul className="space-y-2 text-sm">
                {attendance.map((item) => (
                  <li key={item.id} className="flex items-center justify-between">
                    <span>{item.class_sessions?.classes?.name} · {formatDate(item.class_sessions?.session_date)}</span>
                    <span className="flex items-center gap-2"><Badge value={item.status} /> {formatWhen(item.scanned_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 font-medium">Invoices and balances</h2>
            {invoices.length === 0 ? <p className="text-sm text-slate-500">No invoices yet. Generate them from Fees.</p> : (
              <ul className="space-y-2 text-sm">
                {invoices.map((invoice) => (
                  <li key={invoice.id} className="flex items-center justify-between">
                    <Link className="text-indigo-700" href={`/invoices/${invoice.id}`}>{invoice.invoice_number}</Link>
                    <span>{formatDate(invoice.period_month)} · {money(invoice.balance, currency)} due</span>
                    <Badge value={invoice.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      <Modal open={open} onOpenChange={setOpen} title="Enroll in a class">
        <div className="space-y-3">
          <Field label="Class">
            <Select value={classId} onChange={(event) => setClassId(event.target.value)}>
              <option value="">Select class</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.name} · {money(item.monthly_fee, currency)}</option>)}
            </Select>
          </Field>
          <Field label="Custom monthly fee (optional)">
            <Input value={customFee} onChange={(event) => setCustomFee(event.target.value)} placeholder="Leave blank to use the class fee" />
          </Field>
          <Button onClick={() => void enroll()}>Enroll</Button>
        </div>
      </Modal>
    </div>
  );
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-1 text-sm">{value || "—"}</p>
    </div>
  );
}
