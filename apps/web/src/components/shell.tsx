"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Banknote,
  CalendarDays,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Megaphone,
  QrCode,
  Receipt,
  Settings,
  Users,
  Wallet,
  BookOpen,
  BarChart3,
  UserCog,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

export type Profile = {
  id: string;
  institute_id: string;
  role: "super_admin" | "admin" | "accountant" | "teacher" | "attendance_staff" | "parent";
  full_name: string;
  phone: string | null;
  is_active: boolean;
};

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["super_admin", "admin", "accountant", "teacher", "attendance_staff"] },
  { href: "/students", label: "Students", icon: GraduationCap, roles: ["super_admin", "admin", "teacher", "attendance_staff", "accountant"] },
  { href: "/classes", label: "Classes", icon: BookOpen, roles: ["super_admin", "admin", "teacher", "attendance_staff"] },
  { href: "/academics", label: "Grades & subjects", icon: BookOpen, roles: ["super_admin", "admin"] },
  { href: "/timetable", label: "Timetable", icon: CalendarDays, roles: ["super_admin", "admin", "teacher", "attendance_staff"] },
  { href: "/attendance", label: "Attendance", icon: QrCode, roles: ["super_admin", "admin", "teacher", "attendance_staff"] },
  { href: "/fees", label: "Fees", icon: Wallet, roles: ["super_admin", "admin", "accountant"] },
  { href: "/invoices", label: "Invoices", icon: Receipt, roles: ["super_admin", "admin", "accountant"] },
  { href: "/staff", label: "Staff", icon: Users, roles: ["super_admin", "admin", "accountant"] },
  { href: "/payroll", label: "Payroll", icon: Banknote, roles: ["super_admin", "admin", "accountant"] },
  { href: "/reports", label: "Reports", icon: BarChart3, roles: ["super_admin", "admin", "accountant"] },
  { href: "/announcements", label: "Announcements", icon: Megaphone, roles: ["super_admin", "admin", "teacher", "parent", "accountant"] },
  { href: "/portal", label: "My children", icon: GraduationCap, roles: ["parent"] },
  { href: "/users", label: "Users", icon: UserCog, roles: ["super_admin", "admin"] },
  { href: "/settings", label: "Settings", icon: Settings, roles: ["super_admin", "admin"] },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [institute, setInstitute] = useState("Smart Tuition");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    let active = true;
    void (async () => {
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (!active) return;
        if (authError || !auth.user) {
          window.location.assign("/login");
          return;
        }
        const loaded = await loadProfile(supabase, auth.user.id);
        if (!active) return;
        if ("error" in loaded) {
          setError(loaded.error);
          return;
        }
        setProfile(loaded.profile);
        const { data: instituteRow } = await supabase
          .from("institutes")
          .select("name")
          .eq("id", loaded.profile.institute_id)
          .single();
        if (active && instituteRow?.name) setInstitute(instituteRow.name);
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : "Could not open your workspace.");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function signOut() {
    await createClient().auth.signOut();
    router.replace("/login");
  }

  if (error) {
    return (
      <main className="mx-auto max-w-xl px-6 py-16">
        <h1 className="text-2xl font-semibold">This account has no role yet</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">{error}</p>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Roles are already defined in the database: Super Admin, Admin, Accountant, Teacher, Attendance staff, and Parent. You do not configure them before login. The first confirmed user becomes Super Admin. If this account was created before the SQL ran, open the Supabase SQL editor and run <code>supabase/migrations/20261202120000_backfill_profiles.sql</code>, then sign in again.
        </p>
      </main>
    );
  }

  if (!profile) {
    return <main className="grid min-h-screen place-items-center text-sm text-slate-500">Loading workspace…</main>;
  }

  const items = NAV.filter((item) => item.roles.includes(profile.role));

  return (
    <div className="min-h-screen bg-[#F5F7FB] text-slate-900">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 flex w-72 flex-col bg-[#0B1F3A] text-white transition md:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between px-5 py-5">
          <div>
            <p className="text-xs uppercase tracking-[0.18em] text-indigo-200">Tuition ERP</p>
            <p className="mt-1 font-semibold">{institute}</p>
          </div>
          <button className="md:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          {items.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-200 hover:bg-white/10",
                  active && "bg-white text-[#0B1F3A] hover:bg-white",
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-white/10 p-4">
          <p className="text-sm font-medium">{profile.full_name}</p>
          <p className="text-xs capitalize text-slate-300">{profile.role.replaceAll("_", " ")}</p>
          <button onClick={() => void signOut()} className="mt-3 flex items-center gap-2 text-sm text-slate-200">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </aside>
      {open ? <button className="fixed inset-0 z-20 bg-slate-900/40 md:hidden" onClick={() => setOpen(false)} aria-label="Close menu" /> : null}
      <div className="md:pl-72">
        <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur">
          <button className="rounded-lg p-2 hover:bg-slate-100 md:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <p className="text-sm text-slate-500">Grade 1–11 class, attendance, and fee operations</p>
        </header>
        <div className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</div>
      </div>
    </div>
  );
}

async function loadProfile(
  supabase: ReturnType<typeof createClient>,
  userId: string,
): Promise<{ profile: Profile } | { error: string }> {
  const { data, error } = await supabase
    .from("user_profiles")
    .select("id, institute_id, role, full_name, phone, is_active")
    .eq("id", userId)
    .maybeSingle();
  if (data) return { profile: data as Profile };

  const repaired = await supabase.rpc("ensure_my_profile");
  const row = repaired.data && typeof repaired.data === "object" ? (repaired.data as Profile) : null;
  if (row?.id) return { profile: row };

  const missingTable = error?.code === "PGRST205" || (error?.message ?? "").includes("does not exist");
  if (missingTable) {
    return { error: "The database tables are not installed yet. Run every file in supabase/migrations, in filename order, in the Supabase SQL editor." };
  }
  return {
    error: repaired.error?.message ?? error?.message ?? "This login has no profile row, so no role can be loaded.",
  };
}

export function useSessionProfile() {
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    const supabase = createClient();
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const { data: row } = await supabase
        .from("user_profiles")
        .select("id, institute_id, role, full_name, phone, is_active")
        .eq("id", data.user.id)
        .single();
      if (row) setProfile(row as Profile);
    });
  }, []);
  return profile;
}
