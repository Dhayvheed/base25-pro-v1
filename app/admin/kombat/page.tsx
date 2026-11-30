"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import KombatAdminDesk from "@/components/kombat/KombatAdminDesk";
import { supabase } from "@/lib/supabase";
import "./kombat-admin.css";

type Access = { is_active?: boolean; role?: string };

export default function KombatAdminPage() {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "denied" | "ready" | "error">("loading");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");

  useEffect(() => {
    let active = true;
    async function verify() {
      if (!supabase) {
        if (active) setStatus("error");
        return;
      }
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) {
        if (active) setStatus("error");
        return;
      }
      const user = sessionData.session?.user;
      if (!user) {
        if (active) setStatus("denied");
        return;
      }
      const { data, error } = await supabase.rpc("get_my_staff_access");
      if (error) {
        if (active) setStatus("error");
        return;
      }
      const access = (Array.isArray(data) ? data[0] : data) as Access | null;
      if (!access?.is_active || !["owner", "manager", "attendant"].includes(access.role || "")) {
        if (active) setStatus("denied");
        return;
      }
      if (active) {
        setEmail(user.email || "BASE25 staff");
        setRole(access.role || "attendant");
        setStatus("ready");
      }
    }
    void verify();
    return () => { active = false; };
  }, []);

  async function logout() {
    if (supabase) await supabase.auth.signOut();
    router.replace("/admin");
    router.refresh();
  }

  if (status !== "ready") {
    return (
      <main className="shell kombat-admin-gate">
        <header><Link href="/admin">← BASE25 ADMIN</Link><strong>KOMBAT DESK</strong></header>
        <section>
          <p className="ka-eyebrow">RESTRICTED WORKSPACE</p>
          <h1>{status === "loading" ? "VERIFYING ACCESS" : status === "denied" ? "ACCESS REQUIRED" : "CONNECTION ERROR"}</h1>
          <p>{status === "loading" ? "Checking your BASE25 staff permissions…" : status === "denied" ? "Sign in with an active BASE25 staff account to open the Kombat admin desk." : "We could not verify your staff access. Please try again."}</p>
          <Link href="/admin">OPEN ADMIN LOGIN</Link>
        </section>
      </main>
    );
  }

  return <KombatAdminDesk email={email} role={role} onLogout={logout} />;
}
