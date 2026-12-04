"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";
import PushNotificationSettings from "@/components/PushNotificationSettings";

type Notice = { id:string; notification_type:string; title:string; body:string; href:string; created_at:string; read_at:string|null };
type IncomingChallenge = { id:string; challenger_player_id:string; challenged_player_id:string; status:string; created_at:string; expires_at:string; scheduled_at:string|null; wager_amount:number|null; message:string|null; challenger_username:string|null };

const dateLabel=(value?:string|null)=>value?new Date(value).toLocaleString("en-NG",{weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}):"Time not set";
const timeLeft=(value:string,now:number)=>{const ms=Math.max(0,new Date(value).getTime()-now);const h=Math.floor(ms/3600000);const m=Math.floor(ms%3600000/60000);return h>0?`Reply within ${h}h ${m}m`:`Reply within ${m}m`;};
const relativeTime=(value:string)=>{const ms=Date.now()-new Date(value).getTime();if(ms<60000)return "JUST NOW";if(ms<3600000)return Math.floor(ms/60000)+" MIN AGO";if(ms<86400000)return Math.floor(ms/3600000)+" H AGO";return new Date(value).toLocaleDateString("en-NG",{day:"numeric",month:"short"}).toUpperCase();};

export default function NotificationsPage() {
  const [rows,setRows] = useState<Notice[]>([]);
  const [incoming,setIncoming] = useState<IncomingChallenge[]>([]);
  const [loading,setLoading] = useState(true);
  const [message,setMessage] = useState("");
  const [filter,setFilter] = useState<"all"|"challenges"|"missions"|"results">("all");
  const [busyId,setBusyId] = useState("");
  const [clock,setClock] = useState(()=>Date.now());

  const load = useCallback(async () => {
    if (!supabase) { setMessage("Notifications are unavailable right now."); setLoading(false); return; }
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !session?.user) { setRows([]);setIncoming([]);setMessage("Log in with your linked BASE25 player account to view notifications.");setLoading(false);return; }
    const {data:profile,error:profileError} = await supabase.rpc("get_my_base25_player_profile");
    const own = Array.isArray(profile) ? profile[0] : profile;
    if (profileError || !own?.id) { setRows([]);setIncoming([]);setMessage("This login is not linked to a BASE25 player profile.");setLoading(false);return; }
    const [noticeResult,challengeResult] = await Promise.all([
      supabase.from("notifications").select("id,notification_type,title,body,href,created_at,read_at").eq("recipient_player_id",own.id).order("created_at",{ascending:false}).limit(100),
      supabase.rpc("get_my_incoming_player_challenge")
    ]);
    if (noticeResult.error) {setRows([]);setMessage("We couldn't load notifications: "+noticeResult.error.message);}
    else {setRows((noticeResult.data||[]) as Notice[]);setMessage("");}
    if (challengeResult.error) {setIncoming([]);setMessage("Could not load pending challenges: "+challengeResult.error.message);}
    else setIncoming((challengeResult.data||[]) as unknown as IncomingChallenge[]);
    setLoading(false);
  },[]);

  useEffect(()=>{const timer=window.setInterval(()=>setClock(Date.now()),60000);return()=>window.clearInterval(timer);},[]);

  useEffect(() => {
    if (!supabase) { void load(); return; }
    let active = true;
    const run = async () => { if(!active)return;setLoading(true);await load(); };
    void run();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => { if(active)window.setTimeout(()=>{if(active)void run();},0); });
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
    const unread=rows.filter(n=>!n.read_at).map(n=>n.id);if(!unread.length)return;
    const {error}=await supabase.from("notifications").update({read_at:new Date().toISOString()}).in("id",unread);
    if(error)setMessage(error.message);else setRows(current=>current.map(n=>n.read_at?n:{...n,read_at:new Date().toISOString()}));
  }
  async function respond(id:string,accept:boolean) {
    if(!supabase||busyId)return;setBusyId(id);setMessage("");
    const {error}=await supabase.rpc("respond_to_player_challenge",{p_challenge_id:id,p_accept:accept,p_reason:null});
    if(error)setMessage(error.message);else await load();
    setBusyId("");
  }

  const challengeNotices=useMemo(()=>rows.filter(n=>n.notification_type.toLowerCase().includes("challenge")), [rows]);
  const missionNotices=useMemo(()=>rows.filter(n=>n.notification_type.toLowerCase().includes("mission")), [rows]);
  const resultNotices=useMemo(()=>rows.filter(n=>/result|match|record|king.?s.?pot|prediction/i.test(n.notification_type)), [rows]);
  const visible=filter==="challenges"?challengeNotices:filter==="missions"?missionNotices:filter==="results"?resultNotices:rows;
  const unreadCount=rows.filter(n=>!n.read_at).length;
  const challengeBadgeCount=incoming.length+challengeNotices.filter(n=>!n.read_at&&n.notification_type!=="challenge_received").length;
  const missionBadgeCount=missionNotices.filter(n=>!n.read_at).length;

  return <main className="shell redesign-shell"><SiteNavigation/>
    <section className="notifications-page">
      <header className="notifications-head">
        <Link href="/" className="back-button" aria-label="Back to home">←</Link>
        <h1>Notifications</h1>
        {unreadCount>0&&<button className="mark-all" onClick={()=>void markAllRead()}>Mark all read</button>}
      </header>
      <PushNotificationSettings />
      <div className="notifications-tabs" role="tablist" aria-label="Notification categories">
        <button role="tab" aria-selected={filter==="all"} className={filter==="all"?"active":""} onClick={()=>setFilter("all")}>All</button>
        <button role="tab" aria-selected={filter==="challenges"} className={filter==="challenges"?"active":""} onClick={()=>setFilter("challenges")}>Challenges <span>{challengeBadgeCount}</span></button>
        <button role="tab" aria-selected={filter==="missions"} className={filter==="missions"?"active":""} onClick={()=>setFilter("missions")}>Missions <span>{missionBadgeCount}</span></button>
        <button role="tab" aria-selected={filter==="results"} className={filter==="results"?"active":""} onClick={()=>setFilter("results")}>Results</button>
      </div>
      {loading?<div className="notifications-empty">Loading notifications…</div>:<>
        {(filter==="all"||filter==="challenges")&&incoming.length>0&&<section className="needs-reply">
          <div className="section-label">NEEDS YOUR REPLY</div>
          {incoming.map(c=><article className="incoming-card" key={c.id}>
            <div className="challenge-symbol" aria-hidden="true">×</div>
            <div className="incoming-content">
              <h2>@{c.challenger_username||"A player"} challenged you</h2>
              <p>{dateLabel(c.scheduled_at)} at the base.</p>
              {c.message&&<p className="challenge-message">“{c.message}”</p>}
              {c.wager_amount&&<p className="challenge-wager">Wager: ₦{Number(c.wager_amount).toLocaleString("en-NG")}</p>}
              <div className="challenge-actions">
                <button className="accept" disabled={busyId===c.id} onClick={()=>void respond(c.id,true)}>{busyId===c.id?"Please wait…":"Accept"}</button>
                <button className="decline" disabled={busyId===c.id} onClick={()=>void respond(c.id,false)}>Decline</button>
              </div>
              <div className="reply-time">{timeLeft(c.expires_at,clock)}</div>
              <time>{relativeTime(c.created_at)}</time>
            </div>
            <span className="unread-dot"/>
          </article>)}
        </section>}
        {filter!=="results"&&incoming.length===0&&filter==="challenges"&&<div className="notifications-empty">No challenges need your reply right now.</div>}
        {(filter==="all"||filter==="results"||filter==="challenges"||filter==="missions")&&<section className="earlier-section">
          <div className="section-label">{filter==="results"?"RESULTS":filter==="missions"?"MISSION ACTIVITY":"EARLIER"}</div>
          {visible.filter(n=>n.notification_type!=="challenge_received").length===0?<div className="notifications-empty"><h2>You're all caught up</h2><p>Challenge updates and match results will appear here.</p></div>
          :<div className="notifications-list">{visible.filter(n=>n.notification_type!=="challenge_received").map(n=>{
            const notificationText=(n.notification_type+" "+n.title+" "+n.body).toLowerCase();
            const challenge=notificationText.includes("challenge");
            const cancelled=challenge&&/cancel(?:led|ed|ation)/.test(notificationText);
            const accepted=challenge&&!cancelled&&/accept/.test(notificationText);
            const failed=challenge&&(cancelled||/(declin|expir|missed|no response)/.test(notificationText));
            const result=/result|match|record/i.test(n.notification_type);
            const stateClass=accepted?"accepted":failed?"failed":challenge?"challenge":result?"result":"neutral";
            const mark=accepted?"✓":failed?"×":challenge?"⚔":result?"✓":"◷";
            return <article className={"notification-card "+stateClass+(!n.read_at?" unread":"")} key={n.id}>
              <span className={"notification-mark "+stateClass} aria-hidden="true">{mark}</span>
              <div className="notification-copy"><div className="notification-title-row"><h2>{n.title}</h2>{!n.read_at&&<i className={stateClass}/>}</div><p>{n.body}</p><time>{relativeTime(n.created_at)}</time>
                <div className="notification-actions"><Link href={n.href||"/challenges"} onClick={()=>{if(!n.read_at)void markRead(n.id);}}>Open →</Link>{!n.read_at&&<button onClick={()=>void markRead(n.id)}>Mark read</button>}</div>
              </div>
              {!n.read_at&&<span className={"unread-dot "+stateClass}/>}
            </article>;
          })}</div>}
        </section>}
      </>}
      {message&&<p className="notifications-error">{message}</p>}
      <p className="notifications-footnote">Challenge alerts stay here until you reply or they expire.</p>
    </section>
    <style jsx>{`
      .notifications-page{max-width:780px;min-height:calc(100vh - 130px);margin:16px auto 110px;padding:0 12px 30px;color:#f1f5ee;background:radial-gradient(ellipse at 70% 0%,rgba(10,91,43,.32),transparent 43%)}
      .notifications-head{display:flex;align-items:center;gap:12px;margin:0 0 14px;min-height:54px}
      .back-button{width:48px;height:48px;display:grid;place-items:center;border:1px solid #344239;border-radius:15px;background:#0b110d;font-size:27px;color:#f1f5ee;flex-shrink:0}
      .notifications-head h1{font-size:22px;letter-spacing:-.03em;margin:0;font-weight:850;flex:1}
      .mark-all{margin:0;padding:8px 0;background:transparent;color:#c5f36a;text-decoration:underline;font-size:12px;white-space:nowrap}
      .notifications-tabs{display:flex;gap:9px;margin:0 0 24px}
      .notifications-tabs button{margin:0;min-height:46px;padding:0 18px;border:1px solid #29342d;border-radius:25px;background:#0b100d;color:#f2f5ef;font-size:13px;font-weight:750;gap:9px}
      .notifications-tabs button.active{background:#c5f36a;color:#11170b;border-color:#c5f36a}
      .notifications-tabs span{display:inline-grid;place-items:center;min-width:22px;height:22px;padding:0 6px;border-radius:15px;background:#e84f59;color:white;font-size:11px}
      .section-label{font:700 10px 'DM Mono',monospace;letter-spacing:.19em;color:#e0c65a;margin:0 0 12px}
      .needs-reply{margin-bottom:24px}
      .incoming-card{position:relative;display:flex;gap:12px;padding:16px 14px;border:1px solid #4c6942;border-radius:19px;background:linear-gradient(135deg,#14231a,#0b120e);margin-bottom:10px;box-shadow:0 10px 30px #0002}
      .challenge-symbol{width:46px;height:46px;display:grid;place-items:center;border-radius:50%;background:#293a22;color:#c5f36a;font-size:32px;font-weight:300;flex-shrink:0}
      .incoming-content{min-width:0;flex:1}
      .incoming-content h2{font-size:15px;font-weight:850;line-height:1.3;margin:0}
      .incoming-content p{font-size:12px;line-height:1.5;color:#aeb8ad;margin:5px 0}
      .incoming-content .challenge-message{color:#d1d8ce}
      .incoming-content .challenge-wager{color:#c5f36a;font-weight:800}
      .challenge-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0 8px}
      .challenge-actions button{margin:0;height:46px;border-radius:13px;font-size:13px;font-weight:850}
      .challenge-actions .accept{background:#c5f36a;color:#11170b;border:1px solid #c5f36a}
      .challenge-actions .decline{background:transparent;color:#ef777c;border:1px solid #b85d62}
      .challenge-actions button:disabled{opacity:.55}
      .reply-time{font-size:11px;font-weight:800;color:#e0c65a;margin:7px 0}
      .incoming-content time,.notification-copy time{display:block;font:9px 'DM Mono',monospace;letter-spacing:.08em;color:#7d8a7f;margin-top:7px}
      .unread-dot{width:9px;height:9px;border-radius:50%;background:#f14e59;position:absolute;right:14px;top:17px}.unread-dot.accepted{background:#62d58b}.unread-dot.failed{background:#f14e59}
      .earlier-section{margin-top:26px}
      .earlier-section .section-label{color:#929d94}
      .notifications-list{display:grid;gap:9px}
      .notification-card{position:relative;display:flex;gap:12px;padding:16px 14px;border:1px solid #252e28;border-radius:19px;background:#0b110e}
      .notification-card.unread{border-color:#344b37;background:#101a13}
      .notification-mark{width:46px;height:46px;display:grid;place-items:center;border-radius:50%;font-size:24px;flex-shrink:0}
      .notification-mark.challenge{background:#202b24;color:#c5f36a}
      .notification-mark.accepted{background:#183a26;color:#62d58b}
      .notification-mark.failed{background:#4b171d;color:#ff6872}
      .notification-card.accepted{border-color:#365d40}
      .notification-card.failed{border-color:#a83e45;background:#1b0e10}
      .notification-card.failed.unread{border-color:#d44b53;background:#210f12}
      .notification-card.failed .notification-actions a{color:#ff6872}
      .notification-mark.result{background:#183a26;color:#62d58b}
      .notification-mark.neutral{background:#242b27;color:#9ba69c}
      .notification-copy{min-width:0;flex:1;padding-right:8px}
      .notification-title-row{display:flex;align-items:center;gap:8px}
      .notification-title-row h2{font-size:14px;line-height:1.35;margin:0;font-weight:850}
      .notification-title-row i{width:8px;height:8px;border-radius:50%;background:#f14e59;flex-shrink:0}.notification-title-row i.accepted{background:#62d58b}.notification-title-row i.failed{background:#f14e59}
      .notification-copy p{font-size:12px;line-height:1.5;color:#b0bbb0;margin:5px 0}
      .notification-actions{display:flex;align-items:center;gap:14px;margin-top:10px}
      .notification-actions a{font-size:11px;color:#c5f36a;font-weight:850}
      .notification-actions button{margin:0;padding:5px 0;background:transparent;color:#9ba69c;font-size:10px;border:0}
      .notifications-empty{padding:30px 16px;text-align:center;border:1px solid #29342d;border-radius:17px;background:#0b110e;color:#aab7a4;font-size:13px}
      .notifications-empty h2{color:#f1f5ee;font-size:16px;margin:0 0 7px}.notifications-empty p{font-size:12px;line-height:1.5}
      .notifications-error{font-size:12px;color:#efb86d;margin:14px 0}
      .notifications-footnote{text-align:center;color:#7f8b80;font-size:11px;margin:24px 0 10px}
      @media(max-width:560px){.notifications-page{margin-top:6px;padding:0 8px 24px}.notifications-head h1{font-size:21px}.notifications-tabs{gap:7px}.notifications-tabs button{padding:0 16px}.incoming-card,.notification-card{padding:14px 12px}.challenge-symbol,.notification-mark{width:42px;height:42px}}
    `}</style>
  </main>;
}
