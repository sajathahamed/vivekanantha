"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Textarea } from "@/components/ui";
import { fillTemplate, formatDate, formatWhen, money, whatsAppLink } from "@/lib/format";
import { invoicePdf, receiptPdf } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/client";
import { errorMessage, one } from "@/lib/utils";

type Invoice = {
  id: string;
  invoice_number: string;
  period_month: string;
  invoice_date: string;
  due_date: string;
  status: string;
  subtotal: number;
  discount_total: number;
  previous_balance: number;
  total_amount: number;
  amount_paid: number;
  balance: number;
  students: {
    full_name: string;
    student_code: string;
    parents: { full_name: string; whatsapp_number: string | null; phone: string } | { full_name: string; whatsapp_number: string | null; phone: string }[] | null;
    grades: { name: string } | { name: string }[] | null;
  } | null;
};

type Item = { id: string; description: string; amount: number; discount_amount: number; line_total: number };
type Payment = { id: string; receipt_number: string; amount: number; method: string; paid_at: string; reference: string | null };

export default function InvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [institute, setInstitute] = useState({ name: "Smart Tuition Institute", address: "", phone: "", payment_instructions: "", currency: "LKR" });
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 16));
  const [saving, setSaving] = useState(false);

  async function load() {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("invoices")
      .select("*, students(full_name, student_code, grades(name), parents(full_name, phone, whatsapp_number))")
      .eq("id", params.id)
      .single();
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    const row = data as Invoice;
    setInvoice(row);
    const [itemResult, paymentResult, instituteResult] = await Promise.all([
      supabase.from("invoice_items").select("id, description, amount, discount_amount, line_total").eq("invoice_id", params.id),
      supabase.from("payments").select("id, receipt_number, amount, method, paid_at, reference").eq("invoice_id", params.id).order("paid_at", { ascending: false }),
      supabase.from("institutes").select("name, address, phone, payment_instructions, currency").limit(1).single(),
    ]);
    setItems((itemResult.data ?? []) as Item[]);
    setPayments((paymentResult.data ?? []) as Payment[]);
    if (instituteResult.data) setInstitute(instituteResult.data);
    setAmount(String(row.balance ?? ""));
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  async function record() {
    if (!invoice) return;
    setSaving(true);
    const { error } = await createClient().rpc("record_payment", {
      p_invoice_id: invoice.id,
      p_amount: Number(amount),
      p_method: method,
      p_reference: reference || null,
      p_paid_at: new Date(paidAt).toISOString(),
      p_notes: notes || null,
    });
    setSaving(false);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Payment recorded");
      setOpen(false);
      await load();
    }
  }

  async function send(kind: "invoice" | "reminder" | "receipt") {
    if (!invoice?.students) return;
    const parent = one(invoice.students.parents);
    const templateKey = kind === "reminder" ? "fee_reminder" : kind === "receipt" ? "payment_confirmation" : "invoice_delivery";
    const { data: template } = await createClient().from("notification_templates").select("body").eq("template_key", templateKey).maybeSingle();
    const latest = payments[0];
    const message = fillTemplate(template?.body ?? "Invoice {{invoice_number}} balance {{balance}}", {
      student_name: invoice.students.full_name,
      student_code: invoice.students.student_code,
      invoice_number: invoice.invoice_number,
      due_date: formatDate(invoice.due_date),
      balance: money(invoice.balance, institute.currency),
      total: money(invoice.total_amount, institute.currency),
      period: formatDate(invoice.period_month),
      payment_instructions: institute.payment_instructions ?? "",
      receipt_number: latest?.receipt_number ?? "",
      amount: latest ? money(latest.amount, institute.currency) : "",
      method: latest?.method ?? "",
    });
    const response = await fetch("/api/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: parent?.whatsapp_number || parent?.phone,
        message,
        templateKey,
        relatedType: "invoice",
        relatedId: invoice.id,
      }),
    });
    const payload = (await response.json()) as { shareUrl?: string; delivered?: boolean; error?: string; note?: string };
    if (payload.shareUrl) window.open(payload.shareUrl, "_blank", "noopener,noreferrer");
    toast.message(payload.delivered ? "WhatsApp message sent." : payload.note || payload.error || "Opened WhatsApp so you can send it manually.");
    void whatsAppLink;
  }

  async function download(preview: boolean) {
    if (!invoice?.students) return;
    await invoicePdf({
      institute,
      preview,
      invoice: {
        number: invoice.invoice_number,
        date: formatDate(invoice.invoice_date),
        due: formatDate(invoice.due_date),
        student: invoice.students.full_name,
        studentCode: invoice.students.student_code,
        grade: one(invoice.students.grades)?.name ?? "",
        subtotal: money(invoice.subtotal, institute.currency),
        discount: money(invoice.discount_total, institute.currency),
        previous: money(invoice.previous_balance, institute.currency),
        total: money(invoice.total_amount, institute.currency),
        paid: money(invoice.amount_paid, institute.currency),
        balance: money(invoice.balance, institute.currency),
        status: invoice.status,
      },
      rows: items.map((item) => [item.description, money(item.amount, institute.currency), money(item.discount_amount, institute.currency), money(item.line_total, institute.currency)]),
    });
  }

  async function receipt(payment: Payment, preview: boolean) {
    if (!invoice?.students) return;
    await receiptPdf({
      institute,
      preview,
      receipt: payment.receipt_number,
      student: invoice.students.full_name,
      amount: money(payment.amount, institute.currency),
      method: payment.method,
      paidAt: formatWhen(payment.paid_at),
      invoice: invoice.invoice_number,
      balance: money(invoice.balance, institute.currency),
    });
  }

  if (!invoice || !invoice.students) return <p className="text-sm text-slate-500">Loading invoice…</p>;

  return (
    <div>
      <PageHeader title={invoice.invoice_number} description={`${invoice.students.full_name} · ${invoice.students.student_code}`}>
        <Badge value={invoice.status} />
        <Button variant="outline" onClick={() => void download(true)}>Preview</Button>
        <Button variant="outline" onClick={() => void download(false)}>Download</Button>
        <Button variant="outline" onClick={() => window.print()}>Print</Button>
        <Button variant="outline" onClick={() => void send("invoice")}>WhatsApp</Button>
        <Button variant="outline" onClick={() => void send("reminder")}>Reminder</Button>
        <Button disabled={Number(invoice.balance) <= 0} onClick={() => setOpen(true)}>Record payment</Button>
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_0.8fr]">
        <Card className="p-5">
          <p className="text-sm text-slate-500">Due {formatDate(invoice.due_date)} · Grade {one(invoice.students.grades)?.name ?? "—"}</p>
          <table className="mt-4 w-full text-sm">
            <thead className="text-left text-slate-500"><tr><th>Subject</th><th>Fee</th><th>Discount</th><th>Total</th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-t border-slate-100">
                  <td className="py-2">{item.description}</td>
                  <td>{money(item.amount, institute.currency)}</td>
                  <td>{money(item.discount_amount, institute.currency)}</td>
                  <td>{money(item.line_total, institute.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="mt-4 space-y-1 text-sm">
            <Row label="Subtotal" value={money(invoice.subtotal, institute.currency)} />
            <Row label="Discounts" value={money(invoice.discount_total, institute.currency)} />
            <Row label="Previous balance" value={money(invoice.previous_balance, institute.currency)} />
            <Row label="Total" value={money(invoice.total_amount, institute.currency)} />
            <Row label="Paid" value={money(invoice.amount_paid, institute.currency)} />
            <Row label="Remaining" value={money(invoice.balance, institute.currency)} />
          </dl>
          <p className="mt-4 text-sm text-slate-500">{institute.payment_instructions}</p>
        </Card>
        <Card className="p-5">
          <h2 className="font-medium">Receipts</h2>
          <ul className="mt-3 space-y-3 text-sm">
            {payments.map((payment) => (
              <li key={payment.id} className="rounded-xl border border-slate-100 p-3">
                <p className="font-medium">{payment.receipt_number}</p>
                <p>{money(payment.amount, institute.currency)} · {payment.method.replaceAll("_", " ")}</p>
                <p className="text-slate-500">{formatWhen(payment.paid_at)}</p>
                <Button className="mt-2" size="sm" variant="outline" onClick={() => void receipt(payment, false)}>Receipt PDF</Button>
              </li>
            ))}
            {payments.length === 0 ? <p className="text-slate-500">No payments yet.</p> : null}
          </ul>
        </Card>
      </div>
      <Modal open={open} onOpenChange={setOpen} title="Record payment">
        <div className="grid gap-3">
          <Field label="Amount"><Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
          <Field label="Method">
            <Select value={method} onChange={(event) => setMethod(event.target.value)}>
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="online">Online</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field label="Paid at"><Input type="datetime-local" value={paidAt} onChange={(event) => setPaidAt(event.target.value)} /></Field>
          <Field label="Reference"><Input value={reference} onChange={(event) => setReference(event.target.value)} /></Field>
          <Field label="Notes"><Textarea value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
          <Button disabled={saving} onClick={() => void record()}>{saving ? "Saving…" : "Save payment"}</Button>
        </div>
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between"><dt className="text-slate-500">{label}</dt><dd>{value}</dd></div>;
}
