"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type Player = { id: string; full_name: string; username: string; player_code: string };
type Cup = { id: string; title: string; event_date: string; status: string; predictions_lock_at: string; match_start_at: string; paid_entries: number; pool_ngn: number };
type Predictor = { id: string; prediction_id: string; display_name: string; payment_confirmed: boolean; code_used: boolean; status: string };
type Payout = { id: string; prediction_id: string; display_name: string; rank: number; points: number; amount_ngn: number; status: string };\ntype AdminQuestion = { id:string; title:string; stage_key:string; points:number; status:string };

export default function AdminPredictionCupPage() {
  const [session,setSession] = useState<any>(null);
  const [role,setRole] = useState("");
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const [players,setPlayers] = useState<Player[]>([]);
  const [cups,setCups] = useState<Cup[]>([]);
  const [cupId,setCupId] = useState("");
  const [predictors,setPredictors] = useState<Predictor[]>([]);
  const [payouts,setPayouts] = useState<Payout[]>([]);\n  const [questions,setQuestions] = useState<AdminQuestion[]>([]);
  const [generated,setGenerated] = useState<{prediction_id:string;display_name:string;access_code:string}|null>(null);
  const [name,setName] = useState("");
  const [paid,setPaid] = useState(false);
  const [eventDate,setEventDate] = useState(new Date().toLocaleDateString("en-CA"));
  const [lockTime,setLockTime] = useState(new Date().toLocaleDateString("en-CA")+"T19:50");
  const [startTime,setStartTime] = useState(new Date().toLocaleDateString("en-CA")+"T20:00");
  const [seeds,setSeeds] = useState(["","","","",""]);
  const [stage,setStage] = useState("playin");
  const [stageOne,setStageOne] = useState("");
  const [stageTwo,setStageTwo] = useState("");

  useEffect(()=>{
    if(!supabase)return;
    supabase.auth.getSession().then(({data})=>setSession(data.session));
    const {data:listener}=supabase.auth.onAuthStateChange((_e,s)=>setSession(s));
    return ()=>listener.subscription.unsubscribe();
  },[]);

  const refreshCups = useCallback(async()=>{
    if(!supabase)return;
    const {data,error}=await supabase.rpc("admin_prediction_cup_list");
    if(error){setMessage(error.message);return;}
    const list=(data||[]) as Cup[];setCups(list);
    if(!cupId&&list[0])setCupId(list[0].id);
  },[cupId]);

  const refreshPlayers = useCallback(async()=>{
    if(!supabase)return;
    const {data,error}=await supabase.rpc("admin_list_players");
    if(error){setMessage(error.message);return;}
    setPlayers((data||[]) as Player[]);
  },[]);

  const refreshCupData = useCallback(async(id:string)=>{
    if(!supabase||!id)return;
    const [{data:p,error:pe},{data:pay,error:pa}]=await Promise.all([
      supabase.rpc("admin_prediction_cup_list_predictors",{p_cup_id:id}),
      supabase.rpc("admin_prediction_cup_list_payouts",{p_cup_id:id})
    ]);
    if(pe)setMessage(pe.message);else setPredictors((p||[]) as Predictor[]);
    if(pa)setMessage(pa.message);else setPayouts((pay||[]) as Payout[]);\n    if(event?.id===id)setQuestions((event.questions||[]) as AdminQuestion[]);
  },[]);

  useEffect(()=>{
    async function check(){
      if(!supabase||!session)return;
      const {data,error}=await supabase.rpc("get_my_staff_access");
      const a=Array.isArray(data)?data[0]:null;
      const r=a?.is_active?a.role:"";
      setRole(r==="owner"?"owner":"");
      if(error)setMessage(error.message);
      if(r==="owner"){await refreshPlayers();await refreshCups();}
    }
    void check();
  },[session,refreshPlayers,refreshCups]);

  useEffect(()=>{if(cupId)void refreshCupData(cupId);},[cupId,refreshCupData]);

  async function createCup(event:FormEvent){
    event.preventDefault();if(!supabase)return;
    setBusy(true);setMessage("");
    const {data,error}=await supabase.rpc("admin_prediction_cup_create",{p_event_date:eventDate,p_predictions_lock_at:new Date(lockTime+":00+01:00").toISOString(),p_match_start_at:new Date(startTime+":00+01:00").toISOString()});
    if(error)setMessage(error.message);
    else{
      await supabase.rpc("admin_prediction_cup_set_status",{p_cup_id:data,p_status:"registration_open"});
      setCupId(data);setMessage("Saturday Prediction Cup created. Registration is open.");await refreshCups();
    }
    setBusy(false);
  }

  async function registerPredictor(event:FormEvent){
    event.preventDefault();if(!supabase||!cupId)return;
    if(!paid){setMessage("Confirm the ₦500 payment before generating access.");return;}
    setBusy(true);setGenerated(null);
    const {data,error}=await supabase.rpc("admin_prediction_cup_register",{p_cup_id:cupId,p_display_name:name.trim(),p_payment_confirmed:true});
    if(error)setMessage(error.message);
    else{setGenerated(data);setName("");setPaid(false);setMessage("Registered. Give this one-time code directly to the player.");await refreshCupData(cupId);await refreshCups();}
    setBusy(false);
  }

  async function createQuestions(){
    if(!supabase||!cupId)return;
    if(seeds.some(s=>!s)){setMessage("Choose all five Saturday qualifiers first.");return;}
    const {data:currentEvent}=await supabase.rpc("prediction_cup_public_event");\n    if(currentEvent?.id===cupId&&(currentEvent.questions||[]).length){setMessage("This event already has prediction questions. Do not generate duplicates.");setBusy(false);return;}\n    const selected=seeds.map(id=>players.find(p=>p.id===id)!);
    if(new Set(seeds).size!==5){setMessage("Each seed must be a different player.");return;}
    setBusy(true);setMessage("");
    const opt=(list:Player[])=>list.map(p=>({key:p.id,label:p.full_name+" (@"+p.username+")"}));
    const score=[{key:"2-0",label:"2–0"},{key:"2-1",label:"2–1"}];
    const q=[
      ["playin_winner","playin","winner","Who will win the Play-In: "+selected[3].full_name+" or "+selected[4].full_name+"?",10,opt([selected[3],selected[4]])],
      ["playin_score","playin","score","What will the Play-In score be?",5,score],
      ["semi_a_winner","semi_a","winner","Who will win Semi-Final A: "+selected[0].full_name+" or the Play-In winner?",15,opt([selected[0],selected[3],selected[4]])],
      ["semi_a_score","semi_a","score","What will the Semi-Final A score be?",5,score],
      ["semi_b_winner","semi_b","winner","Who will win Semi-Final B: "+selected[1].full_name+" or "+selected[2].full_name+"?",15,opt([selected[1],selected[2]])],
      ["semi_b_score","semi_b","score","What will the Semi-Final B score be?",5,score],
      ["final_winner","final","winner","Who will become Saturday's King's Pot champion?",25,opt(selected)],
      ["final_score","final","score","What will the Grand Final score be?",20,score]
    ] as const;
    for(const item of q){
      const {error}=await supabase.rpc("admin_prediction_cup_add_question",{p_cup_id:cupId,p_question_key:item[0],p_stage_key:item[1],p_question_type:item[2],p_title:item[3],p_points:item[4],p_options:item[5]});
      if(error){setMessage(error.message);setBusy(false);return;}
    }
    const {error:e1}=await supabase.rpc("admin_prediction_cup_set_stage",{p_cup_id:cupId,p_stage_key:"playin",p_player_one_id:seeds[3],p_player_two_id:seeds[4]});
    const {error:e2}=await supabase.rpc("admin_prediction_cup_set_stage",{p_cup_id:cupId,p_stage_key:"semi_b",p_player_one_id:seeds[1],p_player_two_id:seeds[2]});
    if(e1||e2)setMessage((e1||e2)!.message);else setMessage("Eight standard Saturday questions created. Play-In and Semi-Final B are linked; set later matchups before recording those matches.");
    setBusy(false);
  }

  async function voidQuestion(id:string){
    if(!supabase||!window.confirm("Void this question? It will award no points."))return;
    setBusy(true);const {error}=await supabase.rpc("admin_prediction_cup_void_question",{p_question_id:id});
    setMessage(error?.message||"Question voided.");await refreshCupData(cupId);setBusy(false);
  }

  async function setStageMatch(){
    if(!supabase||!cupId||!stageOne||!stageTwo||stageOne===stageTwo)return;
    setBusy(true);
    const {error}=await supabase.rpc("admin_prediction_cup_set_stage",{p_cup_id:cupId,p_stage_key:stage,p_player_one_id:stageOne,p_player_two_id:stageTwo});
    setMessage(error?.message||stage.replace("_"," ").toUpperCase()+" matchup linked to automatic scoring.");
    setBusy(false);
  }

  async function changeStatus(status:string){
    if(!supabase||!cupId)return;
    setBusy(true);const {error}=await supabase.rpc("admin_prediction_cup_set_status",{p_cup_id:cupId,p_status:status});
    setMessage(error?.message||("Cup status changed to "+status.replaceAll("_"," ")+"."));
    await refreshCups();await refreshCupData(cupId);setBusy(false);
  }

  async function finalize(){
    if(!supabase||!cupId)return;
    if(!window.confirm("Finalize the Saturday Prediction Cup and calculate the Top 3 payouts?"))return;
    setBusy(true);const {data,error}=await supabase.rpc("admin_prediction_cup_finalize",{p_cup_id:cupId});
    setMessage(error?.message||("Final payouts calculated. Pool: ₦"+Number(data?.pool_ngn||0).toLocaleString()));
    await refreshCups();await refreshCupData(cupId);setBusy(false);
  }

  async function markPaid(id:string){
    if(!supabase)return;setBusy(true);
    const {error}=await supabase.rpc("admin_prediction_cup_mark_paid",{p_payout_id:id});
    setMessage(error?.message||"Payout marked as paid.");await refreshCupData(cupId);setBusy(false);
  }

  if(!supabase)return <main className="shell"><h1>Supabase setup required</h1></main>;
  if(!session)return <main className="shell admin-shell"><header className="topbar"><Link className="brand" href="/">BASE<span>25</span> PRO</Link><Link href="/admin">Admin desk</Link></header><section className="admin-card"><h1>Admin login required</h1><p>Sign in through the BASE25 PRO Admin Desk first.</p><Link className="primary" href="/admin">Go to Admin login</Link></section></main>;
  if(!role)return <main className="shell"><h1>Access not authorised</h1><p>Owner or manager access is required.</p></main>;

  const selectedCup=cups.find(c=>c.id===cupId);
  return <main className="shell admin-shell">
    <header className="topbar"><Link className="brand" href="/">BASE<span>25</span> PRO</Link><Link href="/admin">Admin Desk</Link></header>
    <div className="eyebrow">CONTROL ROOM · OFFICIAL PREDICTION CUP</div><h1>Prediction Cup<span>.</span></h1>
    {message&&<div className="notice" role="status">{message}</div>}
    <section className="admin-card">
      <h2>Create Saturday event</h2>
      <form className="form" onSubmit={createCup}>
        <label>Saturday date<input type="date" required value={eventDate} onChange={e=>{const d=e.target.value;setEventDate(d);setLockTime(d+"T19:50");setStartTime(d+"T20:00");}}/></label>
        <label>Prediction lock (local time)<input type="datetime-local" required value={lockTime} onChange={e=>setLockTime(e.target.value)}/></label>
        <label>Match start (local time)<input type="datetime-local" required value={startTime} onChange={e=>setStartTime(e.target.value)}/></label>
        <p className="muted">₦500 entry · 100% pool · 1st 50% / 2nd 30% / 3rd 20%. All matches are Best of 3.</p>
        <button disabled={busy}>Create event & open registration</button>
      </form>
    </section>
    <section className="admin-card">
      <h2>Event control</h2>
      <label>Select event<select value={cupId} onChange={e=>setCupId(e.target.value)}><option value="">Choose event</option>{cups.map(c=><option key={c.id} value={c.id}>{c.event_date} · {c.status}</option>)}</select></label>
      {selectedCup&&<div className="prediction-admin-summary"><p><b>{selectedCup.status.replaceAll("_"," ").toUpperCase()}</b> · {selectedCup.paid_entries} paid entries · Pool ₦{Number(selectedCup.pool_ngn).toLocaleString()}</p><div className="prediction-admin-actions">
        <button type="button" className="secondary" disabled={busy} onClick={()=>changeStatus("locked")}>Lock predictions</button>
        <button type="button" className="secondary" disabled={busy} onClick={()=>changeStatus("live")}>Start live scoring</button>
        <button type="button" className="secondary" disabled={busy} onClick={()=>changeStatus("closed")}>Close & void access</button>
      </div></div>}
    </section>
    {cupId&&<section className="admin-card">
      <h2>Paid registration & access codes</h2>
      <form className="form" onSubmit={registerPredictor}>
        <label>Predictor name<input required value={name} onChange={e=>setName(e.target.value)} placeholder="Name shown on leaderboard"/></label>
        <label className="prediction-paid-check"><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)}/> I have confirmed the ₦500 entry payment</label>
        <button disabled={busy||!paid}>Register & generate one-time code</button>
      </form>
      {generated&&<div className="prediction-code-reveal"><span className="eyebrow">SHOW THIS CODE ONCE</span><strong>{generated.access_code}</strong><p>{generated.prediction_id} · {generated.display_name}</p><button type="button" className="secondary" onClick={()=>navigator.clipboard?.writeText(generated.access_code)}>Copy code</button></div>}
      <h3>Registered predictors</h3>
      <div className="table-wrap"><table><thead><tr><th>ID</th><th>Predictor</th><th>Paid</th><th>Code used</th></tr></thead><tbody>{predictors.map(p=><tr key={p.id}><td>{p.prediction_id}</td><td>{p.display_name}</td><td>{p.payment_confirmed?"Yes":"No"}</td><td>{p.code_used?"Used":"Ready"}</td></tr>)}</tbody></table></div>
    </section>}
    {cupId&&<section className="admin-card">
      <h2>Generate Saturday questions</h2>
      <p className="muted">Choose the five qualifiers in seed order. Standard questions use simple wording and points adding up to 100.</p>
      <div className="form">{seeds.map((id,i)=><label key={i}>Seed {i+1}<select value={id} onChange={e=>setSeeds(prev=>prev.map((v,j)=>j===i?e.target.value:v))}><option value="">Select player</option>{players.map(p=><option key={p.id} value={p.id}>{p.full_name} · {p.player_code}</option>)}</select></label>)}
        <button type="button" disabled={busy} onClick={createQuestions}>Create 8 standard questions</button>\n      <h3>Questions & settlement</h3>
      <div className="table-wrap"><table><thead><tr><th>Question</th><th>Stage</th><th>Points</th><th>Status</th><th></th></tr></thead><tbody>{questions.map(q=><tr key={q.id}><td>{q.title}</td><td>{q.stage_key.replace("_"," ")}</td><td>{q.points}</td><td>{q.status}</td><td>{q.status==="open"&&<button type="button" className="secondary" disabled={busy} onClick={()=>voidQuestion(q.id)}>Void</button>}</td></tr>)}</tbody></table></div>

      </div>
    </section>}
    {cupId&&<section className="admin-card">
      <h2>Link bracket match for auto-scoring</h2>
      <p className="muted">Set the two players before you record that official match. When BASE25 saves the match, its result automatically settles that stage's questions and updates points.</p>
      <div className="form">
        <label>Bracket stage<select value={stage} onChange={e=>setStage(e.target.value)}><option value="playin">Play-In</option><option value="semi_a">Semi-Final A</option><option value="semi_b">Semi-Final B</option><option value="final">Grand Final</option></select></label>
        <label>Player 1<select value={stageOne} onChange={e=>setStageOne(e.target.value)}><option value="">Select player</option>{players.map(p=><option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
        <label>Player 2<select value={stageTwo} onChange={e=>setStageTwo(e.target.value)}><option value="">Select player</option>{players.map(p=><option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
        <button type="button" disabled={busy||!stageOne||!stageTwo||stageOne===stageTwo} onClick={setStageMatch}>Link matchup</button>
      </div>
    </section>}
    {cupId&&<section className="admin-card">
      <h2>Finalize & pay winners</h2>
      <p className="muted">Finalize only after all match questions are settled or voided. This calculates the Top 3 at 50% / 30% / 20% with tied-place shares.</p>
      <button type="button" disabled={busy} onClick={finalize}>Calculate final payouts</button>
      <div className="table-wrap"><table><thead><tr><th>Rank</th><th>Predictor</th><th>Points</th><th>Prize</th><th>Status</th><th></th></tr></thead><tbody>{payouts.map(p=><tr key={p.id}><td>{p.rank}</td><td>{p.display_name}<small>{p.prediction_id}</small></td><td>{p.points}</td><td>₦{Number(p.amount_ngn).toLocaleString()}</td><td>{p.status}</td><td>{p.status==="pending"&&<button type="button" className="secondary" onClick={()=>markPaid(p.id)}>Mark paid</button>}</td></tr>)}</tbody></table></div>
    </section>}
    <footer><b>BASE25 PRO</b><span>Prediction Cup admin</span><Link href="/prediction-cup">Open player page ↗</Link></footer>
    <style jsx>{`
      .prediction-admin-summary{margin-top:14px}.prediction-admin-actions{display:flex;flex-wrap:wrap;gap:8px}.prediction-paid-check{display:flex;align-items:center;gap:10px}.prediction-code-reveal{margin:18px 0;padding:16px;border:1px solid #b7df75;border-radius:14px;background:rgba(183,223,117,.08)}.prediction-code-reveal strong{display:block;font-size:24px;letter-spacing:2px;overflow-wrap:anywhere;margin:8px 0}.prediction-code-reveal p{margin:0 0 12px}
    `}</style>
  </main>;
}
