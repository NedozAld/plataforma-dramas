"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DramaCard, EpisodeSummary } from "@tramia/contracts";
import { api } from "@/lib/client";
import { Poster } from "./DramaCard";

type Item = { drama: DramaCard; episode: EpisodeSummary; positionSeconds: number; progress: number };

/** Fila «Continuar viendo» (solo usuarios registrados). */
export function ContinueWatching() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    api<Item[]>("/v1/me/continue-watching").then(setItems, () => setItems([]));
  }, []);
  if (items.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="px-4 text-lg font-bold sm:text-xl">Continuar viendo</h2>
      <div className="no-scrollbar flex gap-3 overflow-x-auto px-4 pb-2">
        {items.map((it) => (
          <Link key={it.episode.id} href={`/ver/${it.episode.id}`} className="group w-32 shrink-0 sm:w-40">
            <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-night ring-1 ring-white/5 group-hover:ring-coral/60">
              <Poster drama={it.drama} />
              <div className="absolute inset-x-0 bottom-0 h-1.5 bg-white/20">
                <div className="h-full bg-coral" style={{ width: `${Math.round(it.progress * 100)}%` }} />
              </div>
            </div>
            <p className="mt-2 line-clamp-1 text-sm font-semibold">{it.drama.title}</p>
            <p className="text-xs text-mist">Capítulo {it.episode.number}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
