import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const allowed = new Set(["super_admin", "admin", "accountant", "teacher", "attendance_staff"]);

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const authHeader = request.headers.get("Authorization");
  if (!authHeader) return Response.json({ error: "Sign in required" }, { status: 401 });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in required" }, { status: 401 });

  const { data: profile } = await supabase.from("user_profiles").select("role, institute_id").eq("id", auth.user.id).single();
  if (!profile || !allowed.has(profile.role)) return Response.json({ error: "Not authorized" }, { status: 403 });

  const body = await request.json();
  const message = String(body.message ?? "").trim();
  const digits = String(body.to ?? "").replace(/\D/g, "");
  if (!message) return Response.json({ error: "Message is required" }, { status: 400 });

  const token = Deno.env.get("WHATSAPP_TOKEN");
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  let status = "skipped";
  let error: string | null = null;
  let delivered = false;

  if (digits && token && phoneNumberId) {
    const response = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: digits, type: "text", text: { body: message } }),
    });
    if (response.ok) {
      status = "sent";
      delivered = true;
    } else {
      status = "failed";
      error = await response.text();
    }
  } else {
    error = digits
      ? "WhatsApp Cloud API secrets are not configured."
      : "No individual number was provided. Ordinary WhatsApp groups must be shared manually.";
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
    created_by: auth.user.id,
    sent_at: delivered ? new Date().toISOString() : null,
  });

  const shareUrl = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : `https://wa.me/?text=${encodeURIComponent(message)}`;
  return Response.json({
    delivered,
    status,
    error,
    shareUrl,
    note: "The Cloud API sends to individual numbers. It does not post into ordinary WhatsApp groups.",
  });
});
