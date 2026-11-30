"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type Definition = {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  rarity: "common" | "uncommon" | "rare" | "epic" | "legendary";
  unlock_threshold: number;
  is_repeatable: boolean;
  sort_order: number;
};

type PlayerAchievement = {
  achievement_id: string;
  progress_count: number;
  unlocked_at: string | null;
};

const rarityLabel: Record<Definition["rarity"], string> = {
  common: "COMMON", uncommon: "UNCOMMON", rare: "RARE", epic: "EPIC", legendary: "LEGENDARY",
};

export default function PlayerAchievementsPage() {
  const { id } = useParams<{ id: string }>();
  const [username, setUsername] = useState("");
  const [definitions, setDefinitions] = useState<Definition[]>([]);
  const [records, setRecords] = useState<PlayerAchievement[]>([]);
  const [category, setCategory] = useState("All");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase || !id) { setLoading(false); return; }
      const [{ data: player }, { data: defs, error: defsError }, { data: earned, error: earnedError }] = await Promise.all([
        supabase.from("player_public_leaderboard").select("username").eq("id", id).maybeSingle(),
        supabase.from("achievement_definitions").select("id,name,description,category,icon,rarity,unlock_threshold,is_repeatable,sort_order").eq("is_active", true).order("sort_order").order("name"),
        supabase.from("player_achievements").select("achievement_id,progress_count,unlocked_at").eq("player_id", id),
      ]);
      if (!active) return;
      if (defsError || earnedError) setError("We couldn't load this achievement collection.");
      setUsername(player?.username || "Player");
      setDefinitions((defs || []) as Definition[]);
      setRecords((earned || []) as PlayerAchievement[]);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [id]);

  const recordMap = useMemo(() => new Map(records.map((row) => [row.achievement_id, row])), [records]);
  const categories = useMemo(() => ["All", ...Array.from(new Set(definitions.map((d) => d.category)))], [definitions]);
  const unlockedCount = definitions.filter((d) => Boolean(recordMap.get(d.id)?.unlocked_at)).length;
  const visible = definitions.filter((d) => category === "All" || d.category === category);
  const progressTotal = definitions.length;
  const progressPct = progressTotal ? Math.round(unlockedCount / progressTotal * 100) : 0;

  return (
    <main className="shell redesign-shell">
      <SiteNavigation />
      <div style={{maxWidth:900,margin:"24px auto 100px",padding:"0 16px",color:"#f2f5ef"}}>
        <Link href={"/players/" + id} style={{color:"#c5f36a",textDecoration:"none",fontSize:13}}>← Back to {username}'s profile</Link>
        <header style={{margin:"22px 0 20px",padding:22,border:"1px solid #31583c",borderRadius:22,background:"linear-gradient(135deg,#14251a,#09120d)"}}>
          <div style={{fontSize:10,fontWeight:800,letterSpacing:".16em",color:"#b9ed6a"}}>PLAYER LEGACY</div>
          <h1 style={{fontSize:30,margin:"8px 0 5px"}}>{username}'s achievements</h1>
          <p style={{color:"#aab7a4",margin:"0 0 18px",fontSize:13}}>Every badge is earned through recorded BASE25 competition history.</p>
          <div style={{display:"flex",alignItems:"baseline",gap:8}}><strong style={{fontSize:34,color:"#c5f36a"}}>{unlockedCount}</strong><span style={{color:"#9eaa9b"}}>of {progressTotal} unlocked</span><span style={{marginLeft:"auto",fontSize:12,color:"#c5f36a"}}>{progressPct}%</span></div>
          <div style={{height:8,background:"#26372b",borderRadius:20,overflow:"hidden",marginTop:9}}><div style={{height:"100%",width:progressPct+"%",background:"#c5f36a",borderRadius:20}} /></div>
        </header>

        <div style={{display:"flex",gap:8,overflowX:"auto",paddingBottom:8,marginBottom:14}}>
          {categories.map((item) => <button key={item} type="button" onClick={() => setCategory(item)} style={{whiteSpace:"nowrap",padding:"9px 13px",borderRadius:30,border:"1px solid "+(category===item?"#c5f36a":"#344833"),background:category===item?"#c5f36a":"#101913",color:category===item?"#10150d":"#c4cec2",fontWeight:800,fontSize:11}}>{item}</button>)}
        </div>

        {loading ? <p style={{color:"#aab7a4"}}>Loading achievements…</p> : error ? <p style={{color:"#e78d82"}}>{error}</p> : visible.length ? (
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))",gap:11}}>
            {visible.map((achievement) => {
              const record = recordMap.get(achievement.id);
              const unlocked = Boolean(record?.unlocked_at);
              const count = record?.progress_count || 0;
              const progress = Math.min(100, Math.round(count / achievement.unlock_threshold * 100));
              return <article key={achievement.id} style={{padding:16,border:"1px solid "+(unlocked?"#58733d":"#2a382e"),borderRadius:17,background:unlocked?"linear-gradient(145deg,#172419,#0b130d)":"#0b120e",opacity:unlocked?1:.78}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
                  <span style={{fontSize:29,filter:unlocked?"none":"grayscale(1)"}}>{achievement.icon}</span>
                  <span style={{fontSize:9,fontWeight:900,letterSpacing:".1em",color:unlocked?"#c5f36a":"#7d897e"}}>{unlocked?rarityLabel[achievement.rarity]:"LOCKED"}</span>
                </div>
                <h3 style={{fontSize:16,margin:"12px 0 5px"}}>{achievement.name}</h3>
                <p style={{fontSize:12,lineHeight:1.5,color:"#aab7a4",minHeight:54,margin:"0 0 12px"}}>{achievement.description}</p>
                <div style={{display:"flex",justifyContent:"space-between",fontSize:10,color:"#9eaa9b",marginBottom:7}}><span>{achievement.category}</span><strong style={{color:unlocked?"#c5f36a":"#aab7a4"}}>{unlocked?(achievement.is_repeatable?"× "+count:"UNLOCKED"):count+" / "+achievement.unlock_threshold}</strong></div>
                {!unlocked && <div style={{height:5,background:"#26372b",borderRadius:20,overflow:"hidden"}}><div style={{height:"100%",width:progress+"%",background:"#8ca85c"}} /></div>}
                {unlocked && record?.unlocked_at && <div style={{fontSize:10,color:"#8c9b8d"}}>Unlocked {new Date(record.unlocked_at).toLocaleDateString("en-NG",{day:"numeric",month:"short",year:"numeric"})}</div>}
              </article>;
            })}
          </div>
        ) : <div style={{padding:25,border:"1px dashed #344833",borderRadius:16,color:"#9eaa9b",textAlign:"center"}}>No achievements in this category yet.</div>}
      </div>
    </main>
  );
}
