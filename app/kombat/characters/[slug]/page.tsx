import type { Metadata } from "next";
import CharacterDetailClient from "@/components/kombat/CharacterDetailClient";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const readable = slug.split("-").map(part => part ? part[0].toUpperCase() + part.slice(1) : "").join(" ");
  const title = "BASE25 KOMBAT · " + readable;
  return {
    title,
    description: "Verified BASE25 KOMBAT fighter statistics calculated from published, non-voided ranked matches.",
    openGraph: { title, description: "Verified BASE25 KOMBAT fighter statistics.", type: "website" },
  };
}

export default async function KombatCharacterDetailPage({ params }: Props) {
  const { slug } = await params;
  return <CharacterDetailClient slug={slug} />;
}
