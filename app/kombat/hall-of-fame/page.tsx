import type { Metadata } from "next";
import KombatHallOfFameClient from "@/components/kombat/KombatHallOfFameClient";

export const metadata: Metadata = {
  title: "BASE25 KOMBAT · Hall of Fame",
  description: "Every Saturday Kombat champion, remembered permanently.",
  openGraph: {
    title: "BASE25 KOMBAT · Hall of Fame",
    description: "Every Saturday Kombat champion, remembered permanently.",
    type: "website",
  },
};

export default function KombatHallOfFamePage() {
  return <KombatHallOfFameClient />;
}
