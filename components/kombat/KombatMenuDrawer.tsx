"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/?game=mortal-kombat", label: "Kombat Arena", detail: "Competition home" },
  { href: "/kombat/leaderboard", label: "Leaderboard", detail: "Official fighter rankings" },
  { href: "/kombat/characters", label: "Fighter Roster", detail: "Explore the characters" },
  { href: "/kombat/matches", label: "Match History", detail: "Published Kombat results" },
  { href: "/kombat/rivalries", label: "Rivalries", detail: "Head-to-head records" },
  { href: "/kombat/hall-of-fame", label: "Hall of Fame", detail: "Champions and records" },
  { href: "/kombat/coming-soon/how-it-works", label: "How KOMBAT Works", detail: "Rules and competition format" },
];

export default function KombatMenuDrawer() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("base25:kombat-open-menu", show);
    return () => window.removeEventListener("base25:kombat-open-menu", show);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open]);
  return <>
    <button type="button" className="kombat-menu-trigger" aria-label="Open Kombat menu" aria-expanded={open} onClick={() => setOpen(true)}><span></span><span></span><span></span></button>
    <div className={"kombat-menu-backdrop" + (open ? " is-open" : "")} onClick={() => setOpen(false)} aria-hidden="true" />
    <aside className={"kombat-menu-drawer" + (open ? " is-open" : "")} aria-hidden={!open} aria-label="Kombat menu">
      <div className="kombat-menu-head"><div><small>BASE25 PRO</small><strong>KOMBAT <em>MENU</em></strong></div><button type="button" aria-label="Close Kombat menu" onClick={() => setOpen(false)}>×</button></div>
      <div className="kombat-menu-kicker">FIGHTER HUB</div>
      <nav className="kombat-menu-links">
        {links.map((item, index) => {
          const active = item.href === "/?game=mortal-kombat" ? pathname === "/" : pathname === item.href || pathname.startsWith(item.href + "/");
          return <Link key={item.href} href={item.href} className={active ? "active" : ""} onClick={() => setOpen(false)}>
            <span className="kombat-menu-index">{String(index + 1).padStart(2, "0")}</span>
            <span className="kombat-menu-link-copy"><strong>{item.label}</strong><small>{item.detail}</small></span>
            <span className="kombat-menu-arrow">↗</span>
          </Link>;
        })}
      </nav>
      <div className="kombat-menu-footer"><span>THE ARENA IS YOURS.</span><Link href="/admin/kombat" onClick={() => setOpen(false)}>Kombat Admin Desk ↗</Link></div>
    </aside>
  </>;
}
