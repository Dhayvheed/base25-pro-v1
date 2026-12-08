"use client";

import { useEffect, useState } from "react";
import "./preview.css";

export default function ViewerPoolPreview() {
  const [mode, setMode] = useState<"viewer" | "admin">("viewer");
  const [entered, setEntered] = useState(false);
  const [picked, setPicked] = useState<"a" | "b" | null>(null);
  const [code, setCode] = useState("B25-DEMO");
  const [stake, setStake] = useState("1000");
  const [availableBalance, setAvailableBalance] = useState(2000);
  const [poolA, setPoolA] = useState(11000);
  const [poolB, setPoolB] = useState(7500);
  const [ticketsA, setTicketsA] = useState(6);
  const [ticketsB, setTicketsB] = useState(4);
  const [lastStake, setLastStake] = useState<{side: "a" | "b"; amount: number} | null>(null);
  const [lastTicket, setLastTicket] = useState<{side: "a" | "b"; amount: number} | null>(null);
  const [showConfirm, setShowConfirm] = useState<"a" | "b" | null>(null);
  const [stakeError, setStakeError] = useState("");

  const money = (n: number) => "₦" + Math.round(n).toLocaleString("en-NG");
  const stakeValue = Number(stake);
  const potentialReturn = (side: "a" | "b") => {
    const amount = Math.max(0, stakeValue);
    const ownPool = side === "a" ? poolA : poolB;
    const losingPool = side === "a" ? poolB : poolA;
    return amount + losingPool * 0.9 * amount / (ownPool + amount);
  };
  const validStake = Number.isSafeInteger(stakeValue) && stakeValue >= 500 && stakeValue % 100 === 0;
  const exceedsBalance = validStake && stakeValue > availableBalance;
  const startStake = (side: "a" | "b") => {
    if (!validStake) { setStakeError("Enter at least ₦500 in whole ₦100 steps."); setShowConfirm(null); return; }
    if (exceedsBalance) { setStakeError(`Your available balance is ${money(availableBalance)}. Reduce your stake to continue.`); setShowConfirm(null); return; }
    setStakeError("");
    setShowConfirm(side);
  };
  const choose = (side: "a" | "b") => {
    if (!validStake || exceedsBalance) return;
    setAvailableBalance(value => value - stakeValue);
    if (side === "a") { setPoolA(value => value + stakeValue); setTicketsA(value => value + 1); }
    else { setPoolB(value => value + stakeValue); setTicketsB(value => value + 1); }
    const ticket = { side, amount: stakeValue };
    setLastStake(ticket);
    setLastTicket(ticket);
    setStakeError("");
    setPicked(null); // Each confirmed stake is its own ticket; allow another pick.
    setShowConfirm(null);
  };
  const setQuickStake = (amount: number) => { setStake(String(amount)); setLastTicket(null); setShowConfirm(null); setStakeError(""); setPicked(null); };

  // Preview-only simulated incoming stakes. Production must replace this with
  // Supabase Realtime updates from authoritative pool/ticket records.
  useEffect(() => {
    if (mode !== "viewer" || !entered) return;
    const timer = window.setInterval(() => {
      const side = Math.random() < 0.55 ? "a" : "b";
      const amount = [500, 1000, 1500, 2000][Math.floor(Math.random() * 4)];
      if (side === "a") { setPoolA(value => value + amount); setTicketsA(value => value + 1); }
      else { setPoolB(value => value + amount); setTicketsB(value => value + 1); }
      setLastStake({ side, amount });
    }, 6500);
    return () => window.clearInterval(timer);
  }, [mode, entered]);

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
              <div className="vp-poolbar"><i style={{width:`${poolA/(poolA+poolB)*100}%`}}/></div><div className="vp-pool-stats"><span>Pool total <b>{money(poolA+poolB)}</b></span><span>Fee <b>10% of losing pool</b></span></div><div className="vp-live-feed"><span className="vp-live-dot"/> LIVE POOL UPDATE <b>{lastStake ? `${lastStake.side==="a"?"Jesse":"dee4kt"} +${money(lastStake.amount)}` : "Waiting for new stakes"}</b></div>
              <p className="vp-explain">Winning side shares the losing pool after the house fee. Your potential return changes as more people join.</p>
            </div>
            <div className="vp-card vp-stake-card">
              <div className="vp-stake-heading"><div><small>YOUR STAKE</small><b>Choose your amount</b></div><span>Min. ₦500</span></div>
              <div className="vp-demo-balance"><span>AVAILABLE DEMO BALANCE</span><b>{money(availableBalance)}</b><small>Your stake cannot exceed this balance.</small></div>
              {availableBalance < 500 && <button type="button" className="vp-outline" onClick={() => { setAvailableBalance(2000); setStake("1000"); setShowConfirm(null); setPicked(null); }}>Reset demo balance to ₦2,000</button>}
              <label className="vp-stake-input">STAKE AMOUNT (₦)<input type="number" inputMode="numeric" min="500" max={availableBalance} step="100" value={stake} onChange={e => { setStake(e.target.value.replace(/[^0-9]/g, "")); setLastTicket(null); setShowConfirm(null); setStakeError(""); setPicked(null); }} placeholder="500 or more" /></label>
              <div className="vp-stake-chips">{[500,1000,2000,5000].map(amount => <button type="button" key={amount} disabled={amount > availableBalance} className={stakeValue===amount?"active":""} onClick={() => setQuickStake(amount)}>{money(amount)}</button>)}</div>
              {!validStake && <p className="vp-stake-error">Minimum stake is ₦500, in whole ₦100 steps.</p>}
              {exceedsBalance && <p className="vp-stake-error">Stake exceeds your available balance of {money(availableBalance)}. Reduce the amount to continue.</p>}
              {stakeError && <p className="vp-stake-error" role="alert">{stakeError}</p>}
            </div>
            <div className="vp-side-grid">
              <button className={"vp-side "+(picked==="a"?"selected":"")} onClick={() => startStake("a")}><small>{picked==="a"?"YOUR PICK":"PLAYER A"}</small><b>Jesse</b><strong>{money(poolA)}</strong><span>{ticketsA} backers · {Math.round(poolA/(poolA+poolB)*100)}%</span><em>Est. return: {stakeValue>=500?money(potentialReturn("a")):"Enter stake"}</em>{!picked&&<em>Back Jesse ↗</em>}</button>
              <button className={"vp-side "+(picked==="b"?"selected":"")} onClick={() => startStake("b")}><small>{picked==="b"?"YOUR PICK":"PLAYER B"}</small><b>dee4kt</b><strong>{money(poolB)}</strong><span>{ticketsB} backers · {Math.round(poolB/(poolA+poolB)*100)}%</span><em>Est. return: {stakeValue>=500?money(potentialReturn("b")):"Enter stake"}</em>{!picked&&<em>Back dee4kt ↗</em>}</button>
            </div>
            {lastTicket ? <div className="vp-card vp-locked"><span className="vp-lock">✓</span><div><b>Last successful ticket</b><p>You backed {lastTicket.side==="a"?"Jesse":"dee4kt"} with {money(lastTicket.amount)}. You can place another stake while you have enough balance.</p></div></div> : <div className="vp-card vp-note"><b>Choose a player to place your stake.</b><p>Each confirmed stake creates a separate demo ticket. You can stake again until your balance runs out.</p></div>}
            <div className="vp-card vp-estimate"><div><small>{picked?"YOUR POTENTIAL RETURN":"ESTIMATED RETURN"}</small><b>{picked && stakeValue>=500?money(potentialReturn(picked)):"Choose a player"}</b></div><span>Updates as demo stakes arrive<br/>not guaranteed</span></div>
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
      {showConfirm && <div className="vp-modal-back"><div className="vp-modal"><button className="vp-close" onClick={()=>setShowConfirm(null)}>×</button><small>CONFIRM YOUR PICK</small><h2>Back {showConfirm==="a"?"Jesse":"dee4kt"}?</h2><p>This is a visual demo. Confirming only changes the preview state.</p><button className="vp-gold" disabled={!validStake || exceedsBalance} onClick={()=>choose(showConfirm)}>Confirm {money(stakeValue)} demo stake</button>
          {exceedsBalance && <p className="vp-stake-error">You only have {money(availableBalance)} available. This {money(stakeValue)} stake is blocked.</p>}<button className="vp-outline" onClick={()=>{setShowConfirm(null);setStakeError("");setPicked(null);}}>Change stake amount</button><button className="vp-outline" onClick={()=>setShowConfirm(null)}>Cancel</button></div></div>}
    </main>
  );
}
