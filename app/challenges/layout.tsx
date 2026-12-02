import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "BASE25 PRO · Challenges",
  description: "Billiards missions, achievements and player progress on BASE25 PRO.",
  openGraph: { title: "BASE25 PRO · Challenges", description: "Billiards missions, achievements and player progress on BASE25 PRO.", type: "website" },
};

export default function ChallengesLayout({ children }: { children: React.ReactNode }) { return children; }
