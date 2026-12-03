"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";
import IncomingChallengePrompt from "@/components/IncomingChallengePrompt";

type Notice = { id:string; notification_type:string; title:string; body:string; href:string; created_at:string; read_at:string|null };

export default function NotificationsPage() {
  const [rows,setRows] = useState<Notice[]>([]);
  const [loading,setLoading] = useState(true);
  const [message,setMessage] = useState("");
  const [filter,setFilter] = useState<"all"|"unread">("all");

  const load = useCallback(async () => {
    if (!supabase) { setMessage("Notifications are unavailable right now."); setLoading(false); return; }
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) { setRows([]); setMessage("We couldn't verify your sign-in: " + sessionError.message); setLoading(false); return; }
    if (!session?.user) { setRows([]); setMessage("You're signed out. Log in to view your notifications."); setLoading(false); return; }
    const {data:profile,error:profileError} = await supabase.rpc("get_my_base25_player_profile");
    const own = Array.isArray(profile) ? profile[0] : profile;
    if (profileError) { setRows([]); setMessage("Your login is active, but we couldn't load your BASE25 player profile: " + profileError.message); setLoading(false); return; }
    if (!own?.id) { setRows([]); setMessage("You're signed in, but this login is not linked to a BASE25 player profile."); setLoading(false); return; }
    const {data,error} = await supabase.from("notifications")
      .select("id,notification_type,title,body,href,created_at,read_at")
      .eq("recipient_player_id",own.id)
      .order("created_at",{ascending:false}).limit(100);
    if (error) { setRows([]); setMessage("We couldn't load notifications: " + error.message); }
    else { setRows((data||[]) as Notice[]); setMessage(""); }
    setLoading(false);
  },[]);

  useEffect(() => {
    if (!supabase) { void load(); return; }
    let active = true;
    const refreshForSession = async () => {
      const { data: { session } } = await supabase!.auth.getSession();
      if (!active) return;
      if (!session?.user) {
        setRows([]);
        setMessage("Log in with your linked BASE25 player account to view notifications.");
        setLoading(false);
        return;
      }
      setLoading(true);
      await load();
    };
    void refreshForSession();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (session?.user) {
        setLoading(true);
        window.setTimeout(() => { if (active) void load(); }, 0);
      } else {
        setRows([]);
        setMessage("Log in with your linked BASE25 player account to view notifications.");
        setLoading(false);
      }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [load]);

  async function markRead(id:string) {
    if (!supabase) return;
    const {error} = await supabase.from("notifications").update({read_at:new Date().toISOString()}).eq("id",id).is("read_at",null);
    if (error) setMessage(error.message);
    else setRows(current=>current.map(n=>n.id===id?{...n,read_at:new Date().toISOString()}:n));
  }

  async function markAllRead() {
    if (!supabase) return;
    const unread = rows.filter(n=>!n.read_at).map(n=>n.id);
    if (!unread.length) return;
    const {error} = await supabase.from("notifications").update({read_at:new Date().toISOString()}).in("id",unread);
    if (error) setMessage(error.message);
    else setRows(current=>current.map(n=>n.read_at? n : {...n,read_at:new Date().toISOString()}));
  }

  const visible = filter==="unread" ? rows.filter(n=>!n.read_at) : rows;
  const unreadCount = rows.filter(n=>!n.read_at).length;

  return <main className="shell redesign-shell"><SiteNavigation/><IncomingChallengePrompt/>
    <section className="notifications-page">
      <header className="notifications-head">
        <div><small>BASE25 PRO</small><h1>Notifications</h1><p>Important updates about your competition activity.</p></div>
        {unreadCount>0 && <button onClick={markAllRead}>Mark all as read</button>}
      </header>
      {!loading && !message && <div className="notifications-tabs">
        <button className={filter==="all"?"active":""} onClick={()=>setFilter("all")}>All <span>{rows.length}</span></button>
        <button className={filter==="unread"?"active":""} onClick={()=>setFilter("unread")}>Unread <span>{unreadCount}</span></button>
      </div>}
      {loading ? <div className="notifications-empty">Loading notifications…</div>
      : message && !rows.length ? <div className="notifications-empty"><p>{message}</p>{message.startsWith("You're signed out") && <Link href="/login">Player login →</Link>}</div>
      : visible.length===0 ? <div className="notifications-empty"><h2>You're all caught up</h2><p>New challenges and competition updates will appear here.</p></div>
      : <div className="notifications-list">{visible.map(n=><article className={"notification-card"+(!n.read_at?" unread":"")} key={n.id}>
          <span className="notification-mark" aria-hidden="true">●</span>
          <div className="notification-copy"><div className="notification-title-row"><h2>{n.title}</h2>{!n.read_at&&<i>NEW</i>}</div><p>{n.body}</p><time>{new Date(n.created_at).toLocaleString("en-NG",{dateStyle:"medium",timeStyle:"short"})}</time>
            <div className="notification-actions"><Link href={n.href||"/challenges"} onClick={()=>{if(!n.read_at)void markRead(n.id);}}>Open →</Link>{!n.read_at&&<button onClick={()=>void markRead(n.id)}>Mark read</button>}</div>
          </div>
        </article>)}</div>}
      {message && rows.length>0 && <p className="notifications-error">{message}</p>}
    </section>
    <style jsx>{`
      .notifications-page{max-width:850px;margin:30px auto 110px;padding:0 16px;color:#f1f5ee}
      .notifications-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:22px}
      .notifications-head small{font:700 10px monospace;letter-spacing:.18em;color:#c5f36a}
      .notifications-head h1{font-size:clamp(30px,5vw,42px);margin:7px 0}
      .notifications-head p{font-size:13px;color:#9eaa9f;margin:0}
      .notifications-head>button,.notification-actions button{background:transparent;color:#c5f36a;border:1px solid #526744;border-radius:9px;padding:10px 13px;font-size:11px;font-weight:700}
      .notifications-tabs{display:flex;gap:8px;border-bottom:1px solid #293b2e;margin-bottom:12px}
      .notifications-tabs button{background:transparent;color:#9eaa9f;border:0;border-bottom:2px solid transparent;padding:12px 14px;font-size:12px}
      .notifications-tabs button.active{color:#c5f36a;border-bottom-color:#c5f36a}
      .notifications-tabs span{margin-left:5px;color:inherit;opacity:.7}
      .notifications-empty{padding:42px 18px;text-align:center;border:1px dashed #354b38;border-radius:14px;color:#aab7a4;background:#0b1710}
      .notifications-empty h2{color:#f1f5ee;margin:0 0 8px}.notifications-empty p{font-size:13px}.notifications-empty a{color:#c5f36a;font-size:12px}
      .notifications-list{display:grid;gap:9px}
      .notification-card{display:flex;gap:13px;padding:17px;border:1px solid #293b2e;border-radius:13px;background:#0b1710}
      .notification-card.unread{border-color:#5a7839;background:#101d12}
      .notification-mark{color:#647363;font-size:11px;padding-top:4px}.notification-card.unread .notification-mark{color:#c5f36a}
      .notification-copy{min-width:0;flex:1}
      .notification-title-row{display:flex;align-items:center;gap:10px}.notification-title-row h2{font-size:15px;margin:0}
      .notification-title-row i{font:800 9px monospace;color:#10170e;background:#c5f36a;padding:4px 6px;border-radius:4px}
      .notification-copy p{font-size:12px;color:#b0bcb0;line-height:1.5;margin:7px 0}
      .notification-copy time{font-size:10px;color:#7e8d80}
      .notification-actions{display:flex;gap:14px;align-items:center;margin-top:12px}
      .notification-actions a{font-size:11px;color:#c5f36a;font-weight:800}
      .notification-actions button{padding:6px 9px}
      .notifications-error{color:#f0bf79;font-size:12px}
      @media(max-width:560px){.notifications-page{margin-top:18px}.notifications-head{align-items:flex-start;flex-direction:column}.notifications-head>button{align-self:flex-start}}
    `}</style>
  </main>;
}
