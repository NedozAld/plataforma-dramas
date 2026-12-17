import type { Metadata } from "next";
import { Player } from "@/components/Player";

export const metadata: Metadata = { title: "Reproduciendo", robots: { index: false } };

export default async function WatchPage({ params }: { params: Promise<{ episodeId: string }> }) {
  const { episodeId } = await params;
  // key: al pasar al siguiente capítulo el reproductor empieza limpio.
  return <Player key={episodeId} episodeId={episodeId} />;
}
