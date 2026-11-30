"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SiteNavigation from "@/components/SiteNavigation";
import KombatAdminDesk from "@/components/kombat/KombatAdminDesk";
import { supabase } from "@/lib/supabase";

export default function KombatAdminPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function checkAccess() {
      if (!supabase) { setLoading(false); return; }
      const { data: sessionData } = await supabase.auth.getSession();
      const session = sessionData.session;
      if (!session) {
        router.replace("/login?next=%2Fadmin%2Fkombat");
        return;
      }
      const { data, error } = await supabase.rpc("get_my_staff_access");
      const access = Array.isArray(data) ? data[0] : data;
      if (!active) return;
      if (error || !access?.is_active || !["owner", "manager", "attendant"].includes(access.role)) {
        setRole(null);
        setLoading(false);
        return;
      }
      setEmail(session.user.email || "");
      setRole(access.role);
      setLoading(false);
    }
    void checkAccess();
    const { data: listener } = supabase?.auth.onAuthStateChange((_event, session) => {
      if (!session) router.replace("/login?next=%2Fadmin%2Fkombat");
    }) || { data: { subscription: { unsubscribe: () => {} } } };
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [router]);

  const logout = async () => {
    await supabase?.auth.signOut();
    router.replace("/login");
  };

  if (loading) return <main className="shell"><p>Checking Kombat admin access…</p></main>;
  if (!role) return <main className="shell admin-shell"><SiteNavigation /><section className="admin-card"><h1>Access not authorised</h1><p>This account does not have an active BASE25 staff role.</p><Link href="/">Return to BASE25 PRO</Link></section></main>;
  return <KombatAdminDesk email={email} role={role} onLogout={logout} />;
}
