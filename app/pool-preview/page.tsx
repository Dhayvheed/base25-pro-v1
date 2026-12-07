"use client";

import { useState } from "react";
import "./preview.css";

export default function ViewerPoolPreview() {
  const [mode, setMode] = useState<"viewer" | "admin">("viewer");
  const [entered, setEntered] = useState(false);
  const [picked, setPicked] = useState<"a" | "b" | null>(null);
  const [code, setCode] = useState("B25-DEMO");
  const [stake, setStake] = useState("1000");
  const [showConfirm, setShowConfirm] = useState<"a" | "b" | null>(null);

  const money = (n: number) => "₦" + Math.round(n).toLocaleString("en-NG");
  const stakeValue = Number(stake);
  const potentialReturn = (side: "a" | "b") => {
    const amount = Math.max(0, stakeValue);
    const ownPool = side === "a" ? 11000 : 7500;
    const losingPool = side === "a" ? 7500 : 11000;
    return amount + losingPool * 0.9 * amount / (ownPool + amount);
  };
  const choose = (side: "a" | "b") => { setPicked(side); setShowConfirm(null); };
  const setQuickStake = (amount: number) => setStake(String(amount));

  return (
    <main className="vp">
      <div className="vp-preview-tag">UI PREVIEW · DEMO DATA · NO REAL MONEY</div>
      <div className="vp-switch"><button className={mode === "viewer" ? "active" : ""} onClick={() => setMode("viewer")}>Viewer view</button><button className={mode === "admin" ? "active" : ""} onClick={() => setMode("admin")}>Admin view</button></div>
      {mode === "viewer" ? (
        <section className="vp-phone">
          <header className="vp-brand"><span>BASE25 <b>PRO</b></span><small>VIEWER POOL</small></header>
          {!entered ? <div className="vp-card vp-entry">
            <div className="vp-eyebrow">SPECTATOR POOL</div><h1>Back your<br/><em>player.</em></h1>
            <p>Use the one-time code issued by BASE25 staff to enter your pool ticket.</p>
            <label>YOUR ACCESS CODE<input value={code} onChange={e => setCode(e.target.value.toUpperCase())} /></label>
            <button className="vp-gold" onClick={() => setEntered(true)}>Enter pool <span>→</span></button>
            <small className="vp-footnote">18+ only · Staff-managed cash entry and payout</small>
          </div> : <>
            <div className="vp-profile"><div className="vp-avatar">SEN</div><div><b>Sensei's Guest</b><small>Ticket #024 · Stake {money(Number(stake))}</small></div><button onClick={() => {setEntered(false);setPicked(null)}}>Exit</button></div>
            <div className="vp-card vp-match">
              <div className="vp-match-top"><span className="vp-status"><i/> POOL OPEN</span><small>DEMO MATCH · 08:30 PM</small></div>
              <h1>Saturday King’s Final</h1>
              <div className="vp-versus"><div><span className="vp-player-ball">8</span><b>JESSE</b><small>PLAYER A</small></div><strong>VS</strong><div><span className="vp-player-ball red">9</span><b>DEE4KT</b><small>PLAYER B</small></div></div>
              <div className="vp-poolbar"><i/></div><div className="vp-pool-stats"><span>Pool total <b>₦18,500</b></span><span>Fee <b>10% of losing pool</b></span></div>
              <p className="vp-explain">Winning side shares the losing pool after the house fee. Your potential return changes as more people join.</p>
            </div>
            <div className="vp-card vp-stake-card">
              <div className="vp-stake-heading"><div><small>YOUR STAKE</small><b>Choose your amount</b></div><span>Min. ₦500</span></div>
              <label className="vp-stake-input">STAKE AMOUNT (₦)<input type="number" inputMode="numeric" min="500" step="100" value={stake} onChange={e => setStake(e.target.value.replace(/[^0-9]/g, ""))} placeholder="500 or more" /></label>
              <div className="vp-stake-chips">{[500,1000,2000,5000].map(amount => <button type="button" key={amount} className={stakeValue===amount?"active":""} onClick={() => setQuickStake(amount)}>{money(amount)}</button>)}</div>
              {stakeValue < 500 && <p className="vp-stake-error">Minimum stake is ₦500.</p>}
            </div>
            <div className="vp-side-grid">
              <button className={"vp-side "+(picked==="a"?"selected":"")} onClick={() => setShowConfirm("a")}><small>{picked==="a"?"YOUR PICK":"PLAYER A"}</small><b>Jesse</b><strong>₦11,000</strong><span>6 backers · 59%</span>{!picked&&<em>Back Jesse ↗</em>}</button>
              <button className={"vp-side "+(picked==="b"?"selected":"")} onClick={() => setShowConfirm("b")}><small>{picked==="b"?"YOUR PICK":"PLAYER B"}</small><b>dee4kt</b><strong>₦7,500</strong><span>4 backers · 41%</span>{!picked&&<em>Back dee4kt ↗</em>}</button>
            </div>
            {picked ? <div className="vp-card vp-locked"><span className="vp-lock">✓</span><div><b>Pick locked</b><p>You backed {picked==="a"?"Jesse":"dee4kt"}. Your ticket cannot be changed.</p></div></div> : <div className="vp-card vp-note"><b>Choose once. No edits after locking.</b><p>This demo is for preview only. No payment or stake is being collected.</p></div>}
            <div className="vp-card vp-estimate"><div><small>{picked?"YOUR POTENTIAL RETURN":"ESTIMATED RETURN"}</small><b>{picked && stakeValue>=500?money(potentialReturn(picked)):"Choose a player"}</b></div><span>Based on this demo pool<br/>not guaranteed</span></div>
          </>}
          <footer className="vp-footer">BASE25 PRO <span>Built for the love of competition.</span></footer>
        </section>
      ) : (
        <section className="vp-admin">
          <header className="vp-admin-head"><div><small>BASE25 PRO / ADMIN DESK</small><h1>Viewer Pool <em>control.</em></h1></div><span className="vp-admin-badge">DEMO MODE</span></header>
          <div className="vp-admin-metrics"><div><small>ACTIVE POOL</small><b>₦18,500</b><span>10 tickets</span></div><div><small>HOUSE FEE</small><b>10%</b><span>of losing pool</span></div><div><small>STATUS</small><b className="green">Open</b><span>Demo match</span></div></div>
          <div className="vp-admin-grid">
            <div className="vp-card"><div className="vp-eyebrow">MATCH SETUP</div><h2>Create viewer pool</h2><label>Match title<input defaultValue="Saturday King's Final"/></label><div className="vp-fields"><label>Player A<input defaultValue="Jesse"/></label><label>Player B<input defaultValue="dee4kt"/></label></div><div className="vp-fields"><label>Fee %<input defaultValue="10"/></label><label>Minimum stake<input defaultValue="₦500"/></label></div><button className="vp-gold" onClick={e=>{e.currentTarget.textContent="Demo pool created";}}>Create demo pool</button></div>
            <div className="vp-card"><div className="vp-eyebrow">TICKETS & PAYOUTS</div><h2>Pool overview</h2><div className="vp-admin-row"><span>Jesse <small>6 tickets</small></span><b>₦11,000</b></div><div className="vp-admin-row"><span>dee4kt <small>4 tickets</small></span><b>₦7,500</b></div><div className="vp-admin-row total"><span>Total pool</span><b>₦18,500</b></div><div className="vp-admin-row"><span>Potential winner payout</span><b>₦16,650</b></div><button className="vp-outline" onClick={e=>{e.currentTarget.textContent="Demo pool locked";}}>Lock pool</button><button className="vp-outline" onClick={e=>{e.currentTarget.textContent="Demo settlement preview";}}>Preview settlement</button></div>
          </div>
          <p className="vp-disclaimer">Preview only. Controls do not call the database or perform any real settlement.</p>
        </section>
      )}
      {showConfirm && <div className="vp-modal-back"><div className="vp-modal"><button className="vp-close" onClick={()=>setShowConfirm(null)}>×</button><small>CONFIRM YOUR PICK</small><h2>Back {showConfirm==="a"?"Jesse":"dee4kt"}?</h2><p>This is a visual demo. Confirming only changes the preview state.</p><button className="vp-gold" disabled={stakeValue<500} onClick={()=>choose(showConfirm)}>Confirm {money(stakeValue)} demo stake</button><button className="vp-outline" onClick={()=>setShowConfirm(null)}>Cancel</button></div></div>}
    </main>
  );
}
