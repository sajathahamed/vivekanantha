"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionProfile } from "@/components/shell";
import { Button, Card, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

type Template = { id: string; template_key: string; name: string; body: string };
type Target = { id: string; label: string; phone_e164: string | null; share_mode: string; notes: string | null };

export default function SettingsPage() {
  const profile = useSessionProfile();
  const [institute, setInstitute] = useState({ name: "", address: "", phone: "", email: "", whatsapp_number: "", currency: "LKR", payment_instructions: "" });
  const [settings, setSettings] = useState({ default_due_day: 10, late_threshold_minutes: 15, whatsapp_phone_number_id: "", whatsapp_enabled: false, attendance_staff_can_finalize: true });
  const [templates, setTemplates] = useState<Template[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [target, setTarget] = useState({ label: "", phone_e164: "", notes: "Share manually into the class group. Cloud API cannot post to ordinary groups." });

  async function load() {
    const supabase = createClient();
    const [instituteResult, settingsResult, templateResult, targetResult] = await Promise.all([
      supabase.from("institutes").select("name, address, phone, email, whatsapp_number, currency, payment_instructions").limit(1).single(),
      supabase.from("system_settings").select("default_due_day, late_threshold_minutes, whatsapp_phone_number_id, whatsapp_enabled, attendance_staff_can_finalize").limit(1).single(),
      supabase.from("notification_templates").select("id, template_key, name, body").order("name"),
      supabase.from("whatsapp_targets").select("id, label, phone_e164, share_mode, notes").order("label"),
    ]);
    if (instituteResult.data) setInstitute({ ...institute, ...instituteResult.data });
    if (settingsResult.data) setSettings({ ...settings, ...settingsResult.data, whatsapp_phone_number_id: settingsResult.data.whatsapp_phone_number_id ?? "" });
    setTemplates((templateResult.data ?? []) as Template[]);
    setTargets((targetResult.data ?? []) as Target[]);
  }

  useEffect(() => { void load(); }, []);

  async function saveInstitute() {
    if (!profile) return;
    const { error } = await createClient().from("institutes").update(institute).eq("id", profile.institute_id);
    if (error) toast.error(errorMessage(error));
    else toast.success("Institute saved");
  }

  async function saveSettings() {
    if (!profile) return;
    const { error } = await createClient().from("system_settings").update({
      ...settings,
      whatsapp_phone_number_id: settings.whatsapp_phone_number_id || null,
    }).eq("institute_id", profile.institute_id);
    if (error) toast.error(errorMessage(error));
    else toast.success("Settings saved");
  }

  async function saveTemplate(template: Template) {
    const { error } = await createClient().from("notification_templates").update({ body: template.body }).eq("id", template.id);
    if (error) toast.error(errorMessage(error));
    else toast.success(`${template.name} saved`);
  }

  async function addTarget() {
    if (!profile || target.label.trim().length < 2) return;
    const { error } = await createClient().from("whatsapp_targets").insert({
      institute_id: profile.institute_id,
      label: target.label.trim(),
      phone_e164: target.phone_e164 || null,
      share_mode: "manual_share",
      notes: target.notes,
    });
    if (error) toast.error(errorMessage(error));
    else {
      setTarget({ ...target, label: "", phone_e164: "" });
      await load();
    }
  }

  async function demo() {
    const { error } = await createClient().rpc("load_demo_data");
    if (error) toast.error(errorMessage(error));
    else toast.success("Sample classes, teacher, and students were added");
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Settings" description="Institute profile, due dates, message templates, and WhatsApp sharing." />
      <Card className="grid gap-3 p-5 md:grid-cols-2">
        <Field label="Institute name"><Input value={institute.name ?? ""} onChange={(event) => setInstitute({ ...institute, name: event.target.value })} /></Field>
        <Field label="Phone"><Input value={institute.phone ?? ""} onChange={(event) => setInstitute({ ...institute, phone: event.target.value })} /></Field>
        <Field label="Email"><Input value={institute.email ?? ""} onChange={(event) => setInstitute({ ...institute, email: event.target.value })} /></Field>
        <Field label="WhatsApp number"><Input value={institute.whatsapp_number ?? ""} onChange={(event) => setInstitute({ ...institute, whatsapp_number: event.target.value })} /></Field>
        <Field label="Currency"><Input value={institute.currency ?? "LKR"} onChange={(event) => setInstitute({ ...institute, currency: event.target.value })} /></Field>
        <Field label="Address"><Input value={institute.address ?? ""} onChange={(event) => setInstitute({ ...institute, address: event.target.value })} /></Field>
        <div className="md:col-span-2"><Field label="Payment instructions"><Textarea value={institute.payment_instructions ?? ""} onChange={(event) => setInstitute({ ...institute, payment_instructions: event.target.value })} /></Field></div>
        <Button onClick={() => void saveInstitute()}>Save institute</Button>
      </Card>
      <Card className="grid gap-3 p-5 md:grid-cols-2">
        <Field label="Default due day"><Input type="number" min={1} max={28} value={settings.default_due_day} onChange={(event) => setSettings({ ...settings, default_due_day: Number(event.target.value) })} /></Field>
        <Field label="Late after minutes"><Input type="number" min={0} value={settings.late_threshold_minutes} onChange={(event) => setSettings({ ...settings, late_threshold_minutes: Number(event.target.value) })} /></Field>
        <Field label="WhatsApp phone number ID"><Input value={settings.whatsapp_phone_number_id} onChange={(event) => setSettings({ ...settings, whatsapp_phone_number_id: event.target.value })} /></Field>
        <p className="text-sm text-slate-500 md:col-span-2">The Cloud API token stays in the server environment as WHATSAPP_TOKEN. It is never stored in the browser. Ordinary WhatsApp groups are shared manually.</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.whatsapp_enabled} onChange={(event) => setSettings({ ...settings, whatsapp_enabled: event.target.checked })} /> WhatsApp enabled</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.attendance_staff_can_finalize} onChange={(event) => setSettings({ ...settings, attendance_staff_can_finalize: event.target.checked })} /> Attendance staff can finalize</label>
        <Button onClick={() => void saveSettings()}>Save rules</Button>
      </Card>
      <Card className="space-y-4 p-5">
        <h2 className="font-medium">WhatsApp share targets</h2>
        {targets.map((item) => <p key={item.id} className="text-sm">{item.label} · {item.phone_e164 || "No number"} · {item.share_mode.replaceAll("_", " ")}</p>)}
        <div className="grid gap-2 md:grid-cols-2">
          <Input placeholder="Class group label" value={target.label} onChange={(event) => setTarget({ ...target, label: event.target.value })} />
          <Input placeholder="Optional individual number" value={target.phone_e164} onChange={(event) => setTarget({ ...target, phone_e164: event.target.value })} />
        </div>
        <Button variant="outline" onClick={() => void addTarget()}>Add share target</Button>
      </Card>
      {templates.map((template) => (
        <Card key={template.id} className="space-y-2 p-5">
          <h2 className="font-medium">{template.name}</h2>
          <Textarea value={template.body} onChange={(event) => setTemplates(templates.map((item) => item.id === template.id ? { ...item, body: event.target.value } : item))} />
          <Button variant="outline" onClick={() => void saveTemplate(template)}>Save template</Button>
        </Card>
      ))}
      <Card className="p-5">
        <h2 className="font-medium">Development sample</h2>
        <p className="mt-1 text-sm text-slate-500">Adds Grade 8 Mathematics, one sample teacher, and four sample students only when no students exist.</p>
        <Button className="mt-3" variant="navy" onClick={() => void demo()}>Load sample data</Button>
      </Card>
    </div>
  );
}
