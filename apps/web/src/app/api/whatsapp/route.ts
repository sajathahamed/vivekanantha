import { NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";

const ROLES = ["super_admin", "admin", "accountant", "teacher", "attendance_staff"];

export async function POST(request: Request) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("id, role, institute_id")
    .eq("id", user.id)
    .single();
  if (!profile || !ROLES.includes(profile.role)) {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  const body = (await request.json()) as {
    to?: string;
    message?: string;
    templateKey?: string;
    relatedType?: string;
    relatedId?: string;
  };
  const message = body.message?.trim();
  if (!message) return NextResponse.json({ error: "Message is required" }, { status: 400 });

  const digits = (body.to ?? "").replace(/\D/g, "");
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  let status: "sent" | "skipped" | "failed" = "skipped";
  let error: string | null = null;
  let delivered = false;

  if (digits && token && phoneNumberId) {
    const response = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: digits,
        type: "text",
        text: { body: message },
      }),
    });
    if (response.ok) {
      status = "sent";
      delivered = true;
    } else {
      status = "failed";
      error = await response.text();
    }
  } else if (!digits) {
    error = "No individual WhatsApp number was provided. Use the share link for manual group sharing.";
  } else {
    error = "WhatsApp Cloud API is not configured. Set WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID on the server. Group posting is not automatic.";
  }

  await supabase.from("notification_logs").insert({
    institute_id: profile.institute_id,
    channel: "whatsapp",
    template_key: body.templateKey ?? null,
    recipient: digits || null,
    message,
    status,
    error,
    related_type: body.relatedType ?? null,
    related_id: body.relatedId ?? null,
    created_by: user.id,
    sent_at: delivered ? new Date().toISOString() : null,
  });

  const shareUrl = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  return NextResponse.json({
    delivered,
    status,
    error,
    shareUrl,
    note: "Official WhatsApp Business Cloud API sends to individual opted-in numbers. It does not post into ordinary WhatsApp groups. Share the link or PDF into the group manually.",
  });
}
