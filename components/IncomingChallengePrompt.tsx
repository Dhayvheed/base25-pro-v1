"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Incoming = {
  id:string; challenger_player_id:string; challenged_player_id:string; status:string;
  created_at:string; expires_at:string; scheduled_at:string|null; wager_amount:number|null;
  message:string|null; challenger_username:string|null;
};
const lagos = (value:string, options:Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-NG",{timeZone:"Africa/Lagos",...options}).format(new Date(value));

export default function IncomingChallengePrompt() {
  const [playerId,setPlayerId] = useState("");
  const [challenge,setChallenge] = useState<Incoming|null>(null);
  const [dismissed,setDismissed] = useState<string[]>([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    setError("");
    const {data:profile,error:profileError} = await supabase.rpc("get_my_base25_player_profile");
    const own = Array.isArray(profile)?profile[0]:profile;
    if (profileError) {
      console.error("Incoming challenge prompt: profile lookup failed", profileError);
      setPlayerId(""); setChallenge(null); setError("Could not verify your BASE25 player profile. Tap retry to check incoming challenges.");
      return;
    }
    if (!own?.id) {
      setPlayerId(""); setChallenge(null); setError("This login is not linked to a BASE25 player profile, so incoming challenges cannot be checked.");
      return;
    }
    setPlayerId(own.id);
    const {data,error:loadError} = await supabase.rpc("get_my_incoming_player_challenge");
    if (loadError) { console.error("Incoming challenge prompt: challenge lookup failed", loadError); setChallenge(null); setError("Could not load your incoming challenge. Tap retry. " + loadError.message); return; }
    const rows=(data||[]) as unknown as Incoming[];
    const suppressed = typeof window!=="undefined" ? window.sessionStorage.getItem("base25-challenge-dismissed") : null;
    const suppressedIds = suppressed ? suppressed.split(",") : [];
    const next=rows.find(row=>!dismissed.includes(row.id)&&!suppressedIds.includes(row.id))||null;
    setChallenge(next);
  },[dismissed]);

  useEffect(()=>{
    if (!supabase) return;
    let alive=true;
    const run=async()=>{if(alive)await load();};
    void run();
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{
      if(!alive)return;
      if(session?.user)window.setTimeout(()=>{if(alive)void load();},0);
      else{setPlayerId("");setChallenge(null);}
    });
    const refresh=window.setInterval(()=>{if(alive)void load();},30000);
    return()=>{alive=false;subscription.unsubscribe();window.clearInterval(refresh);};
  },[load]);

  useEffect(()=>{
    if(!supabase||!playerId)return;
    const channel=supabase.channel("incoming-player-challenge-"+playerId)
      .on("postgres_changes",{event:"*",schema:"public",table:"player_challenges",filter:"challenged_player_id=eq."+playerId},()=>{void load();})
      .subscribe();
    return()=>{void supabase!.removeChannel(channel);};
  },[playerId,load]);

  async function respond(accept:boolean) {
    if(!supabase||!challenge||busy)return;
    setBusy(true);setError("");
    const {error:responseError}=await supabase.rpc("respond_to_player_challenge",{p_challenge_id:challenge.id,p_accept:accept});
    if(responseError){setError(responseError.message);setBusy(false);return;}
    setChallenge(null);setBusy(false);setDismissed(current=>[...current,challenge.id]);
    await load();
  }
  function later() {
    if(!challenge)return;
    const ids=typeof window!=="undefined"?(window.sessionStorage.getItem("base25-challenge-dismissed")||"").split(",").filter(Boolean):[];
    if(!ids.includes(challenge.id))ids.push(challenge.id);
    window.sessionStorage.setItem("base25-challenge-dismissed",ids.join(","));
    setDismissed(current=>[...current,challenge.id]);setChallenge(null);setError("");
  }

  if(!challenge) {
    if(!error)return null;
    return <div role="alert" style={{position:"fixed",right:12,bottom:12,zIndex:10001,maxWidth:340,padding:16,border:"1px solid #c5f36a",borderRadius:14,background:"#101a12",color:"#f4f6ef",boxShadow:"0 12px 40px #0009"}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12}}>
        <strong>Challenge check needs attention</strong>
        <button type="button" aria-label="Close challenge error" onClick={()=>setError("")} style={{border:"1px solid #344239",borderRadius:9,padding:"5px 10px",background:"transparent",color:"#c5ccc5",fontSize:20,lineHeight:1}}>×</button>
      </div>
      <p style={{fontSize:12,lineHeight:1.5,color:"#c5ccc5"}}>{error}</p>
      <button type="button" onClick={()=>void load()} style={{border:0,borderRadius:9,padding:"10px 14px",background:"#c5f36a",color:"#10170e",fontWeight:800}}>Retry</button>
    </div>;
  }
  return <div className="incoming-challenge-overlay" role="dialog" aria-modal="true" aria-labelledby="incoming-challenge-heading">
    <section className="incoming-challenge-card">
      <div className="incoming-challenge-top"><span>⚔ NEW CHALLENGE</span><small>BILLIARDS</small></div>
      <div className="incoming-challenge-avatar">{(challenge.challenger_username||"P").charAt(0).toUpperCase()}</div>
      <h2 id="incoming-challenge-heading">{challenge.challenger_username||"A player"} challenges you!</h2>
      <p className="incoming-challenge-sub">Official Billiards challenge · BASE25 PRO</p>
      {challenge.scheduled_at&&<div className="incoming-challenge-info"><span>▣</span><div><strong>{lagos(challenge.scheduled_at,{weekday:"short",day:"numeric",month:"short"})} · {lagos(challenge.scheduled_at,{hour:"numeric",minute:"2-digit"})}</strong><small>At the base · official match</small></div></div>}
      {challenge.message&&<div className="incoming-challenge-message"><span>▱</span><em>“{challenge.message}”</em></div>}
      {challenge.wager_amount&&<div className="incoming-challenge-wager">WAGER · ₦{Number(challenge.wager_amount).toLocaleString("en-NG")}</div>}
      <div className="incoming-challenge-deadline"><small>REPLY BEFORE</small><strong>{lagos(challenge.expires_at,{weekday:"short",day:"numeric",month:"short"})} · {lagos(challenge.expires_at,{hour:"numeric",minute:"2-digit"})}</strong><span>A response is required before the deadline</span></div>
      <button className="incoming-accept" onClick={()=>void respond(true)} disabled={busy}>✓　{busy?"Submitting…":"Accept challenge"}</button>
      <button className="incoming-decline" onClick={()=>void respond(false)} disabled={busy}>×　Decline</button>
      <button className="incoming-later" onClick={later} disabled={busy}>Decide later</button>
      {error&&<p className="incoming-challenge-error" role="alert">{error}</p>}
      <p className="incoming-challenge-footnote">Accept to lock in the match. Decline tells your opponent straight away. “Decide later” keeps it in your notifications.</p>
    </section>
    <style jsx>{`
      .incoming-challenge-overlay{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:14px;background:rgba(2,7,4,.88);backdrop-filter:blur(9px);overflow:auto}
      .incoming-challenge-card{width:min(100%,540px);max-height:calc(100dvh - 28px);overflow:auto;border:1px solid #c5f36a;border-radius:26px;background:linear-gradient(145deg,#142019,#0b120e);padding:24px;color:#f4f6ef;box-shadow:0 24px 90px #000b}
      .incoming-challenge-top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:20px}.incoming-challenge-top span{border:1px solid #526744;background:#1b2a1b;color:#c5f36a;border-radius:999px;padding:8px 12px;font:800 11px monospace}.incoming-challenge-top small{color:#a5b0a6;font:700 11px monospace;letter-spacing:.12em}
      .incoming-challenge-avatar{width:76px;height:76px;border:3px solid #c5f36a;border-radius:50%;display:grid;place-items:center;font-size:36px;font-weight:900;color:#c5f36a;margin-bottom:14px}
      h2{font-size:clamp(27px,6vw,36px);line-height:1.08;letter-spacing:-.04em;margin:0}.incoming-challenge-sub{font-size:13px;color:#aab6ac;margin:9px 0 20px}
      .incoming-challenge-info,.incoming-challenge-message{display:flex;align-items:center;gap:12px;border:1px solid #293a2e;background:#080f0b;border-radius:15px;padding:14px;margin-top:11px}.incoming-challenge-info>span,.incoming-challenge-message>span{color:#c5f36a;font-size:21px}.incoming-challenge-info strong{display:block;font-size:15px}.incoming-challenge-info small{display:block;color:#a5b0a6;font-size:12px;margin-top:3px}.incoming-challenge-message{color:#cbd3cb;font-size:14px}
      .incoming-challenge-wager{margin-top:10px;color:#d5b957;font:800 11px monospace}.incoming-challenge-deadline{display:grid;gap:7px;text-align:center;border:1px solid #62562a;background:#211f12;border-radius:15px;padding:14px;margin:17px 0}.incoming-challenge-deadline small{font:700 10px monospace;color:#d5b957;letter-spacing:.1em}.incoming-challenge-deadline strong{font:800 clamp(18px,4vw,24px) monospace;color:#c5f36a}.incoming-challenge-deadline span{font-size:11px;color:#aab5a7}
      .incoming-accept,.incoming-decline{width:100%;border-radius:15px;padding:17px 14px;font-size:17px;font-weight:900;margin-top:10px}.incoming-accept{border:1px solid #c5f36a;background:#c5f36a;color:#071008}.incoming-decline{border:1px solid #e16c74;background:transparent;color:#ef7b83}.incoming-accept:disabled,.incoming-decline:disabled,.incoming-later:disabled{opacity:.6}
      .incoming-later{display:block;margin:16px auto 0;border:0;background:transparent;color:#c5ccc5;text-decoration:underline;font-size:13px;font-weight:700;padding:8px}.incoming-challenge-footnote{text-align:center;color:#8e9b90;font-size:11px;line-height:1.5;margin:12px 0 0}.incoming-challenge-error{color:#f0bf79;text-align:center;font-size:12px}
    `}</style>
  </div>;
}
