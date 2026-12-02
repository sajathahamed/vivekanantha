"use client";

import { FormEvent, useState } from "react";
import { toast } from "sonner";
import { Button, Field, Input } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/utils";

export default function LoginPage() {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setFormError(null);
    try {
      const supabase = createClient();
      if (password.length < 8) throw new Error("Use a password of at least 8 characters.");
      if (mode === "sign-up") {
        if (fullName.trim().length < 2) throw new Error("Enter your full name.");
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: fullName.trim() } },
        });
        if (error) throw error;
        if (!data.session) {
          const message = "Account created. Open the confirmation email, then sign in. The first confirmed user becomes Super Admin. You do not pick a role here.";
          setFormError(message);
          toast.success(message);
          setMode("sign-in");
          setLoading(false);
          return;
        }
      } else {
        const { error } = await Promise.race([
          supabase.auth.signInWithPassword({ email: email.trim(), password }),
          new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error("Sign-in did not finish. Confirm this email under Supabase Authentication → Users, then try again.")), 20000);
          }),
        ]);
        if (error) throw error;
      }
      window.location.assign("/dashboard");
    } catch (error) {
      const message = friendlyAuthError(errorMessage(error));
      setFormError(message);
      toast.error(message);
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden bg-[#0B1F3A] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div>
          <p className="text-sm uppercase tracking-[0.2em] text-indigo-200">Smart Tuition</p>
          <h1 className="mt-6 max-w-md text-4xl font-semibold leading-tight">Run every class, payment, and attendance list from one desk.</h1>
        </div>
        <p className="max-w-sm text-sm text-slate-300">Grades 1 to 11, subject enrollments, QR attendance, invoices, and payroll share one secure Supabase backend.</p>
      </section>
      <section className="flex items-center justify-center px-6 py-16">
        <form onSubmit={(event) => void onSubmit(event)} className="w-full max-w-md space-y-4">
          <div>
            <h2 className="text-2xl font-semibold">{mode === "sign-in" ? "Sign in" : "Create the institute account"}</h2>
            <p className="mt-1 text-sm text-slate-500">Roles are created by the database. The first confirmed account is Super Admin. Later staff are added from Users.</p>
          </div>
          {formError ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{formError}</p> : null}
          {mode === "sign-up" ? (
            <Field label="Full name">
              <Input value={fullName} onChange={(event) => setFullName(event.target.value)} required />
            </Field>
          ) : null}
          <Field label="Email">
            <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </Field>
          <Field label="Password">
            <Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          </Field>
          <Button className="w-full" disabled={loading} type="submit">
            {loading ? "Please wait…" : mode === "sign-in" ? "Sign in" : "Create account"}
          </Button>
          <button
            type="button"
            className="text-sm text-indigo-700"
            onClick={() => setMode(mode === "sign-in" ? "sign-up" : "sign-in")}
          >
            {mode === "sign-in" ? "First time? Create the Super Admin account" : "Already confirmed? Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}

function friendlyAuthError(message: string) {
  const lower = message.toLowerCase();
  if (lower.includes("email not confirmed")) {
    return "This email is not confirmed yet. Open the confirmation link, or in Supabase open Authentication → Users and confirm the account. A role is assigned after that.";
  }
  if (lower.includes("invalid login")) {
    return "Email or password does not match. If this is a new account, confirm the email first.";
  }
  return message;
}
