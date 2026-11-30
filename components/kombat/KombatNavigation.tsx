"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Active = "arena" | "leaderboard" | "characters" | "matches" | "rivalries" | "hall";
const items: Array<{ key: Active; label: string; href: string }> = [
  { key: "arena", label: "Arena", href: "/?game=mortal-kombat" },
  { key: "leaderboard", label: "Ranks", href: "/kombat/leaderboard" },
  { key: "characters", label: "Fighters", href: "/kombat/characters" },
  { key: "matches", label: "Matches", href: "/kombat/coming-soon/matches" },
  { key: "rivalries", label: "Rivals", href: "/kombat/rivalries" },
  { key: "hall", label: "Hall", href: "/kombat/hall-of-fame" },
];

export default function KombatNavigation({ active }: { active: Active }) {
  const pathname = usePathname();
  return (
    <nav className="kombat-bottom-nav" aria-label="Kombat navigation">
      {items.map((item) => {
        const selected = active === item.key || (item.key === "arena" && pathname === "/");
        return <Link key={item.key} href={item.href} className={selected ? "active" : ""} aria-current={selected ? "page" : undefined}>
          <span aria-hidden="true">{({ arena: "⌂", leaderboard: "▤", characters: "⚔", matches: "◷", rivalries: "↔", hall: "♛" } as Record<Active, string>)[item.key]}</span>
          <small>{item.label}</small>
        </Link>;
      })}
    </nav>
  );
}
