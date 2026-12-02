import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { supabaseUrl } from "@/lib/supabase/env";
import { createServerSupabase } from "@/lib/supabase/server";

const ALLOWED = ["admin", "accountant", "teacher", "attendance_staff", "parent"] as const;

export async function POST(request: Request) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  const { data: profile } = await supabase.from("user_profiles").select("role").eq("id", user.id).single();
  if (!profile || !["super_admin", "admin"].includes(profile.role)) {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  const body = (await request.json()) as {
    email?: string;
    password?: string;
    fullName?: string;
    role?: string;
    phone?: string;
  };
  if (!body.email || !body.password || !body.fullName || !body.role) {
    return NextResponse.json({ error: "Email, password, name, and role are required" }, { status: 400 });
  }
  if (body.password.length < 8) return NextResponse.json({ error: "Password must be at least 8 characters" }, { status: 400 });
  if (!ALLOWED.includes(body.role as (typeof ALLOWED)[number])) {
    return NextResponse.json({ error: "Choose a valid role. Super Admin cannot be created from this form." }, { status: 400 });
  }
  if (profile.role === "admin" && body.role === "super_admin") {
    return NextResponse.json({ error: "Admins cannot create a Super Admin" }, { status: 403 });
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    return NextResponse.json(
      { error: "Add SUPABASE_SERVICE_ROLE_KEY to the server environment to create staff logins. Do not expose that key in the browser or mobile app." },
      { status: 501 },
    );
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await admin.auth.admin.createUser({
    email: body.email.trim(),
    password: body.password,
    email_confirm: true,
    app_metadata: { role: body.role },
    user_metadata: { full_name: body.fullName.trim(), phone: body.phone ?? "" },
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ id: data.user?.id });
}
