"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionProfile } from "@/components/shell";
import { Button, Card, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { formatWhen } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

type Announcement = { id: string; title: string; body: string; audience: string; created_at: string };

export default function AnnouncementsPage() {
  const profile = useSessionProfile();
  const [rows, setRows] = useState<Announcement[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  async function load() {
    const { data, error } = await createClient().from("announcements").select("id, title, body, audience, created_at").order("created_at", { ascending: false });
    if (error) toast.error(errorMessage(error));
    setRows((data ?? []) as Announcement[]);
  }

  useEffect(() => { void load(); }, []);

  async function publish() {
    if (!profile || title.trim().length < 3 || body.trim().length < 3) {
      toast.error("Enter a title and a message");
      return;
    }
    const { data, error } = await createClient().from("announcements").insert({
      institute_id: profile.institute_id,
      title: title.trim(),
      body: body.trim(),
      audience: "all",
      created_by: profile.id,
    }).select("id").single();
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    await fetch("/api/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: `${title.trim()}\n\n${body.trim()}`, templateKey: "announcement", relatedType: "announcement", relatedId: data.id }),
    });
    toast.success("Announcement published. Share the WhatsApp window if it opened.");
    setTitle("");
    setBody("");
    await load();
  }

  const canWrite = profile && ["super_admin", "admin"].includes(profile.role);

  return (
    <div>
      <PageHeader title="Announcements" description="Messages are stored here. WhatsApp delivery uses an individual number or a manual share link." />
      {canWrite ? (
        <Card className="mb-4 space-y-3 p-5">
          <Field label="Title"><Input value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
          <Field label="Message"><Textarea value={body} onChange={(event) => setBody(event.target.value)} /></Field>
          <Button onClick={() => void publish()}>Publish</Button>
        </Card>
      ) : null}
      <div className="space-y-3">
        {rows.map((row) => (
          <Card key={row.id} className="p-5">
            <p className="font-medium">{row.title}</p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{row.body}</p>
            <p className="mt-2 text-xs text-slate-400">{formatWhen(row.created_at)} · {row.audience}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}
