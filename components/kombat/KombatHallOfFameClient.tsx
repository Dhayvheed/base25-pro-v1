"use client";

import Link from "next/link";
import KombatPageShell from "@/components/kombat/KombatPageShell";
import { KombatCard } from "@/components/kombat/KombatUI";

export default function KombatHallOfFameClient() {
  return (
    <KombatPageShell active="hall">
      <div className="kombat-hof-page">
        <header className="kombat-hof-intro">
          <div className="kombat-hof-eyebrow">MORTAL KOMBAT 11 · SATURDAY CHAMPIONS</div>
          <h1>HALL OF <em>FAME</em></h1>
          <p>Every Saturday champion, kept forever. Weekly rankings reset, but a title never does.</p>
        </header>

        <KombatCard className="kombat-hof-empty">
          <div className="kombat-hof-empty-mark" aria-hidden="true">♛</div>
          <div className="kombat-hof-empty-kicker">THE FIRST CHAPTER</div>
          <h2>No Kombat champion yet.</h2>
          <p>The first Saturday final crowns one.</p>
          <Link href="/kombat/leaderboard" className="kombat-hof-empty-link">VIEW KOMBAT LEADERBOARD <span aria-hidden="true">→</span></Link>
        </KombatCard>

        <section className="kombat-hof-section" aria-labelledby="kombat-hof-champion-table">
          <div className="kombat-hof-section-kicker">MOST TITLES</div>
          <h2 id="kombat-hof-champion-table">CHAMPION TABLE</h2>
          <div className="kombat-hof-section-empty">The champion table will appear after the first title is awarded.</div>
        </section>

        <section className="kombat-hof-section" aria-labelledby="kombat-hof-timeline">
          <div className="kombat-hof-section-kicker">TIMELINE</div>
          <div className="kombat-hof-section-heading"><h2 id="kombat-hof-timeline">EVERY CHAMPION</h2><span className="kombat-hof-steel-tag">NEWEST FIRST</span></div>
          <div className="kombat-hof-section-empty">No crowned weeks to display yet.</div>
        </section>

        <section className="kombat-hof-section" aria-labelledby="kombat-hof-fighters">
          <div className="kombat-hof-section-kicker">CHAMPION FIGHTERS</div>
          <h2 id="kombat-hof-fighters">FIGHTERS BEHIND THE TITLES</h2>
          <div className="kombat-hof-section-empty">Fighter title counts will appear here after a champion is crowned.</div>
        </section>

        <section className="kombat-hof-section" aria-labelledby="kombat-hof-records">
          <div className="kombat-hof-section-kicker">ALL-TIME RECORDS</div>
          <h2 id="kombat-hof-records">RECORD BOOK</h2>
          <div className="kombat-hof-record-empty">Official Kombat records will be calculated from ranked matches and frozen weekly snapshots.</div>
        </section>

        <p className="kombat-hof-footer">A champion is added automatically when an admin crowns the Saturday winner. Weeks without a prize are recorded without a prize. Entries are permanent. Only the owner can correct a past week.</p>
      </div>
    </KombatPageShell>
  );
}
