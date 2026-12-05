"use client";
import "../../viewer-pool.css";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type PublicPlayer={id:string;username:string;player_code:string;photo_url:string|null};
export default function ViewerPoolPublicProfile(){
 const params=useParams<{code:string}>();const code=decodeURIComponent(String(params.code||""));
 const [player,setPlayer]=useState<PublicPlayer|null>(null),[loading,setLoading]=useState(true);
 useEffect(()=>{let active=true;async function load(){if(!supabase){setLoading(false);return;}const {data}=await supabase.from("players").select("id,username,player_code,photo_url").eq("player_code",code).maybeSingle();if(active){setPlayer(data as PublicPlayer|null);setLoading(false);}}void load();return()=>{active=false};},[code]);
 return <main className="shell redesign-shell viewer-pool-page"><SiteNavigation/><div className="vp-wrap">
  <div className="vp-kicker">BASE25 PRO · VIEWER PROFILE</div>
  {loading?<section className="vp-card"><p className="vp-muted">Loading public profile…</p></section>:!player?<section className="vp-card"><h1>Profile not found</h1><p className="vp-muted">This BASE25 player code does not match a public profile.</p><Link className="vp-primary" href="/viewer-pool">Open Viewer Pool</Link></section>:<section className="vp-card">
   <div className="vp-card-head"><div><span className="vp-label">PUBLIC STAKING PROFILE</span><h2>@{player.username}</h2><p className="vp-muted">{player.player_code}</p></div><span className="vp-avatar">{player.photo_url?<img src={player.photo_url} alt="" style={{width:"100%",height:"100%",borderRadius:"50%",objectFit:"cover"}}/>:player.username[0]?.toUpperCase()}</span></div>
   <p className="vp-muted" style={{marginTop:16}}>This link identifies the public BASE25 player profile. It does not grant access to the account, wallet, balance or private staking history.</p>
   <Link className="vp-primary" href="/viewer-pool">View match pools</Link>
  </section>}
 </div></main>;
}
