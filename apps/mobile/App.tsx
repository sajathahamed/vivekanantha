import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Linking from "expo-linking";
import { StatusBar } from "expo-status-bar";
import { supabase } from "./src/supabase";

type Profile = { id: string; role: string; full_name: string; institute_id: string };
type Tab = "home" | "scan" | "students" | "finance" | "more";

const STAFF = ["super_admin", "admin", "teacher", "attendance_staff", "accountant"];

export default function App() {
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<Tab>("home");

  useEffect(() => {
    void supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) await loadProfile();
      setReady(true);
    });
  }, []);

  async function loadProfile() {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    const { data } = await supabase
      .from("user_profiles")
      .select("id, role, full_name, institute_id")
      .eq("id", auth.user.id)
      .single();
    if (data) setProfile(data as Profile);
  }

  async function signIn() {
    setMessage("");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setMessage(error.message);
    else await loadProfile();
  }

  async function signOut() {
    await supabase.auth.signOut();
    setProfile(null);
    setTab("home");
  }

  if (!ready) return <View style={styles.center}><ActivityIndicator /></View>;
  if (!profile) {
    return (
      <SafeAreaView style={styles.screen}>
        <Text style={styles.brand}>Smart Tuition</Text>
        <Text style={styles.muted}>Sign in with the same account as the web dashboard.</Text>
        <TextInput style={styles.input} autoCapitalize="none" placeholder="Email" value={email} onChangeText={setEmail} />
        <TextInput style={styles.input} secureTextEntry placeholder="Password" value={password} onChangeText={setPassword} />
        {message ? <Text style={styles.error}>{message}</Text> : null}
        <Pressable style={styles.primary} onPress={() => void signIn()}><Text style={styles.primaryText}>Sign in</Text></Pressable>
        <StatusBar style="dark" />
      </SafeAreaView>
    );
  }

  const tabs: Tab[] = STAFF.includes(profile.role) ? ["home", "scan", "students", "finance", "more"] : ["home", "finance", "more"];

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.body}>
        {tab === "home" ? <Home profile={profile} /> : null}
        {tab === "scan" ? <Scanner /> : null}
        {tab === "students" ? <Students /> : null}
        {tab === "finance" ? <Finance role={profile.role} /> : null}
        {tab === "more" ? <More profile={profile} onSignOut={() => void signOut()} /> : null}
      </View>
      <View style={styles.tabs}>
        {tabs.map((item) => (
          <Pressable key={item} onPress={() => setTab(item)} style={styles.tab}>
            <Text style={item === tab ? styles.tabActive : styles.tabText}>{item === "scan" ? "Scan" : item[0].toUpperCase() + item.slice(1)}</Text>
          </Pressable>
        ))}
      </View>
      <StatusBar style="dark" />
    </SafeAreaView>
  );
}

function Home({ profile }: { profile: Profile }) {
  const [summary, setSummary] = useState<Record<string, number | string> | null>(null);
  useEffect(() => {
    void supabase.rpc("dashboard_summary").then(({ data }) => setSummary(data as Record<string, number | string>));
  }, []);
  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text style={styles.title}>Hello, {profile.full_name}</Text>
      <Text style={styles.muted}>{profile.role.replaceAll("_", " ")}</Text>
      <View style={styles.grid}>
        <Metric label="Students" value={summary?.active_students} />
        <Metric label="Present today" value={summary?.today_present} />
        <Metric label="Outstanding" value={summary?.monthly_outstanding} />
        <Metric label="Pending invoices" value={summary?.pending_invoices} />
      </View>
    </ScrollView>
  );
}

function Scanner() {
  const [permission, requestPermission] = useCameraPermissions();
  const [classes, setClasses] = useState<{ id: string; name: string; institute_id: string; start_time: string; end_time: string }[]>([]);
  const [classId, setClassId] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [banner, setBanner] = useState("");
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    void supabase.from("classes").select("id, name, institute_id, start_time, end_time").eq("is_active", true).order("name").then(({ data }) => {
      setClasses(data ?? []);
    });
  }, []);

  async function openSession() {
    const selected = classes.find((item) => item.id === classId);
    if (!selected) return;
    const today = new Date().toISOString().slice(0, 10);
    const existing = await supabase.from("class_sessions").select("id").eq("class_id", selected.id).eq("session_date", today).eq("start_time", selected.start_time).maybeSingle();
    if (existing.data?.id) {
      setSessionId(existing.data.id);
      return;
    }
    const created = await supabase.from("class_sessions").insert({
      institute_id: selected.institute_id,
      class_id: selected.id,
      session_date: today,
      start_time: selected.start_time,
      end_time: selected.end_time,
    }).select("id").single();
    if (created.error) setBanner(created.error.message);
    else setSessionId(created.data.id);
  }

  async function onScan(value: string) {
    if (locked || !sessionId) return;
    setLocked(true);
    const { data, error } = await supabase.rpc("scan_attendance", { p_session_id: sessionId, p_token: value });
    if (error) setBanner(error.message);
    else {
      const result = data as { full_name: string; status: string; duplicate: boolean };
      setBanner(result.duplicate ? `${result.full_name} was already marked ${result.status}` : `${result.full_name} marked ${result.status}`);
    }
    setTimeout(() => setLocked(false), 1200);
  }

  if (!sessionId) {
    return (
      <ScrollView contentContainerStyle={styles.pad}>
        <Text style={styles.title}>Choose a class</Text>
        {classes.map((item) => (
          <Pressable key={item.id} onPress={() => setClassId(item.id)} style={[styles.row, classId === item.id && styles.rowOn]}>
            <Text>{item.name}</Text>
          </Pressable>
        ))}
        <Pressable style={styles.primary} onPress={() => void openSession()}><Text style={styles.primaryText}>Open today’s session</Text></Pressable>
        {banner ? <Text style={styles.error}>{banner}</Text> : null}
      </ScrollView>
    );
  }

  if (!permission?.granted) {
    return (
      <View style={styles.pad}>
        <Text style={styles.title}>Camera access</Text>
        <Text style={styles.muted}>The scanner uses the camera only while this screen is open.</Text>
        <Pressable style={styles.primary} onPress={() => void requestPermission()}><Text style={styles.primaryText}>Allow camera</Text></Pressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <CameraView
        style={{ flex: 1 }}
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={locked ? undefined : ({ data }) => void onScan(data)}
      />
      <View style={styles.scanCard}>
        <Text style={styles.scanText}>{banner || "Point at a student QR code"}</Text>
        <Pressable onPress={() => setSessionId("")}><Text style={styles.link}>Change class</Text></Pressable>
      </View>
    </View>
  );
}

function Students() {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<{ id: string; full_name: string; student_code: string; status: string }[]>([]);

  async function search() {
    let request = supabase.from("students").select("id, full_name, student_code, status").order("full_name").limit(40);
    if (query.trim()) request = request.ilike("full_name", `%${query.trim()}%`);
    const { data } = await request;
    setRows(data ?? []);
  }

  useEffect(() => { void search(); }, []);

  return (
    <View style={styles.pad}>
      <Text style={styles.title}>Students</Text>
      <TextInput style={styles.input} placeholder="Search name" value={query} onChangeText={setQuery} onSubmitEditing={() => void search()} />
      <FlatList data={rows} keyExtractor={(item) => item.id} renderItem={({ item }) => (
        <View style={styles.row}><Text style={styles.strong}>{item.full_name}</Text><Text style={styles.muted}>{item.student_code} · {item.status}</Text></View>
      )} />
    </View>
  );
}

function Finance({ role }: { role: string }) {
  const [rows, setRows] = useState<{ id: string; invoice_number: string; balance: number; status: string; students: { full_name: string } | { full_name: string }[] | null }[]>([]);
  const canCollect = ["super_admin", "admin", "accountant"].includes(role);

  useEffect(() => {
    void supabase.from("invoices").select("id, invoice_number, balance, status, students(full_name)").in("status", ["unpaid", "partially_paid", "overdue"]).order("due_date").limit(30).then(({ data }) => {
      setRows((data ?? []) as typeof rows);
    });
  }, []);

  async function collect(id: string, balance: number) {
    if (!canCollect) return;
    const { error } = await supabase.rpc("record_payment", {
      p_invoice_id: id,
      p_amount: balance,
      p_method: "cash",
      p_reference: null,
      p_paid_at: new Date().toISOString(),
      p_notes: "Collected from the mobile app",
    });
    if (!error) {
      setRows((current) => current.filter((row) => row.id !== id));
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text style={styles.title}>Open invoices</Text>
      {rows.map((row) => {
        const student = Array.isArray(row.students) ? row.students[0] : row.students;
        return (
          <View key={row.id} style={styles.row}>
            <Text style={styles.strong}>{student?.full_name ?? row.invoice_number}</Text>
            <Text style={styles.muted}>{row.invoice_number} · {row.status} · {row.balance}</Text>
            {canCollect ? <Pressable onPress={() => void collect(row.id, Number(row.balance))}><Text style={styles.link}>Record full cash payment</Text></Pressable> : null}
          </View>
        );
      })}
    </ScrollView>
  );
}

function More({ profile, onSignOut }: { profile: Profile; onSignOut: () => void }) {
  const [classes, setClasses] = useState<{ name: string; start_time: string; classroom: string | null }[]>([]);
  const [notes, setNotes] = useState<{ title: string; body: string }[]>([]);

  useEffect(() => {
    void supabase.from("classes").select("name, start_time, classroom").eq("is_active", true).order("start_time").limit(12).then(({ data }) => setClasses(data ?? []));
    void supabase.from("announcements").select("title, body").order("created_at", { ascending: false }).limit(5).then(({ data }) => setNotes(data ?? []));
  }, []);

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text style={styles.title}>Timetable</Text>
      {classes.map((item) => <Text key={item.name} style={styles.line}>{item.start_time.slice(0, 5)} · {item.name} · {item.classroom || "Room"}</Text>)}
      <Text style={[styles.title, { marginTop: 24 }]}>Announcements</Text>
      {notes.map((item) => <Text key={item.title} style={styles.line}>{item.title}: {item.body}</Text>)}
      <Pressable style={styles.primary} onPress={() => void Linking.openURL("https://wa.me/?text=Smart%20Tuition%20update")}><Text style={styles.primaryText}>Share via WhatsApp</Text></Pressable>
      <Text style={styles.muted}>Cloud API messages are sent from the web server. This button opens a manual share, including for class groups.</Text>
      <Pressable onPress={onSignOut}><Text style={styles.link}>Sign out {profile.full_name}</Text></Pressable>
    </ScrollView>
  );
}

function Metric({ label, value }: { label: string; value: unknown }) {
  return <View style={styles.metric}><Text style={styles.muted}>{label}</Text><Text style={styles.metricValue}>{String(value ?? "—")}</Text></View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F5F7FB" },
  body: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  pad: { padding: 20, gap: 12 },
  brand: { fontSize: 28, fontWeight: "700", color: "#0B1F3A", marginBottom: 8 },
  title: { fontSize: 24, fontWeight: "700", color: "#0F172A" },
  muted: { color: "#64748B", marginBottom: 8 },
  error: { color: "#DC2626" },
  input: { backgroundColor: "white", borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 12, padding: 12, marginTop: 8 },
  primary: { backgroundColor: "#4F46E5", borderRadius: 12, padding: 14, marginTop: 16, alignItems: "center" },
  primaryText: { color: "white", fontWeight: "600" },
  tabs: { flexDirection: "row", borderTopWidth: 1, borderTopColor: "#E2E8F0", backgroundColor: "white", paddingBottom: 8 },
  tab: { flex: 1, alignItems: "center", paddingVertical: 12 },
  tabText: { color: "#64748B", fontSize: 12 },
  tabActive: { color: "#4F46E5", fontWeight: "700", fontSize: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  metric: { width: "47%", backgroundColor: "white", borderRadius: 16, padding: 16 },
  metricValue: { fontSize: 22, fontWeight: "700", marginTop: 6 },
  row: { backgroundColor: "white", borderRadius: 14, padding: 14, marginTop: 8 },
  rowOn: { borderWidth: 2, borderColor: "#4F46E5" },
  strong: { fontWeight: "600" },
  link: { color: "#4F46E5", marginTop: 8 },
  line: { marginTop: 8, color: "#0F172A" },
  scanCard: { position: "absolute", left: 16, right: 16, bottom: 16, backgroundColor: "white", borderRadius: 16, padding: 16 },
  scanText: { fontWeight: "600" },
});
