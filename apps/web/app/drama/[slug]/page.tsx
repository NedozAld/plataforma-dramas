import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import type { Metadata } from "next";
import type { DramaDetail } from "@tramia/contracts";
import { Poster } from "@/components/DramaCard";
import { FavoriteButton } from "@/components/FavoriteButton";
import { formatDuration } from "@/lib/format";

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:4000";

async function load(slug: string): Promise<DramaDetail | { redirect: string } | null> {
  const res = await fetch(`${API}/v1/dramas/${encodeURIComponent(slug)}`, { cache: "no-store", redirect: "manual" });
  if (res.status === 404 || res.status === 400) return null;
  if (res.status === 301) return (await res.json()) as { redirect: string };
  if (!res.ok) throw new Error(`API ${res.status}`);
  return (await res.json()) as DramaDetail;
}

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await load((await params).slug);
  if (!d || "redirect" in d) return {};
  return { title: d.title, description: d.synopsis, openGraph: { title: d.title, description: d.synopsis, images: d.poster ? [d.poster.url] : [] } };
}

const MATURITY: Record<string, string> = { all: "Todos los públicos", r13: "+13", r16: "+16", r18: "+18" };

export default async function DramaPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const d = await load(slug);
  if (!d) notFound();
  if ("redirect" in d) permanentRedirect(`/drama/${d.redirect}`);

  const first = d.seasons[0]?.episodes[0];
  if ((await searchParams).reproducir && first) redirect(`/ver/${first.id}`);

  return (
    <div>
      <section className="relative isolate overflow-hidden">
        <div className="absolute inset-0 -z-10">
          {d.backdrop ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={d.backdrop.url} alt="" className="h-full w-full object-cover opacity-30 blur-sm" />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/80 to-ink/40" />
        </div>
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-end">
          <div className="w-40 shrink-0 overflow-hidden rounded-2xl shadow-2xl ring-1 ring-white/10 sm:w-56">
            <div className="aspect-[2/3]">
              <Poster drama={d} />
            </div>
          </div>
          <div className="max-w-2xl space-y-4">
            <h1 className="text-3xl font-extrabold leading-tight sm:text-4xl">{d.title}</h1>
            {d.originalTitle && <p className="text-mist">{d.originalTitle}</p>}
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              {d.releaseYear && <span className="rounded-full bg-white/10 px-3 py-1">{d.releaseYear}</span>}
              <span className="rounded-full bg-white/10 px-3 py-1">{MATURITY[d.maturity] ?? d.maturity}</span>
              <span className="rounded-full bg-white/10 px-3 py-1">{d.episodeCount} capítulos</span>
              {d.genres.map((g) => (
                <Link key={g.slug} href={`/catalogo?genero=${g.slug}`} className="rounded-full bg-lavender/20 px-3 py-1 text-lavender hover:bg-lavender/30">{g.name}</Link>
              ))}
              {d.categories.map((c) => (
                <Link key={c.slug} href={`/catalogo?categoria=${c.slug}`} className="rounded-full bg-amber/15 px-3 py-1 text-amber hover:bg-amber/25">{c.name}</Link>
              ))}
            </div>
            <p className="text-mist sm:text-lg">{d.synopsis}</p>
            <div className="flex flex-wrap gap-3">
              {first && (
                <Link href={`/ver/${first.id}`} className="inline-flex items-center gap-2 rounded-full bg-coral px-6 py-3 font-bold text-ink hover:bg-coral-dark">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
                  Ver capítulo 1
                </Link>
              )}
              <FavoriteButton dramaId={d.id} />
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-10 px-4 py-8">
        {d.description && (
          <section className="max-w-3xl space-y-2">
            <h2 className="text-lg font-bold">Sobre la historia</h2>
            <p className="whitespace-pre-line text-mist">{d.description}</p>
          </section>
        )}
        {d.seasons.map((s) => (
          <section key={s.id} className="space-y-4">
            <h2 className="text-lg font-bold">{d.seasons.length > 1 ? `Temporada ${s.number}${s.title ? `: ${s.title}` : ""}` : "Capítulos"}</h2>
            <ol className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10">
              {s.episodes.map((e) => (
                <li key={e.id}>
                  <Link
                    href={`/ver/${e.id}`}
                    className="flex aspect-square flex-col items-center justify-center rounded-xl bg-night ring-1 ring-white/5 transition hover:bg-plum hover:ring-coral/60"
                    title={e.title ?? `Capítulo ${e.number}`}
                  >
                    <span className="text-lg font-extrabold">{e.number}</span>
                    {e.durationSeconds ? <span className="text-[11px] text-mist">{formatDuration(e.durationSeconds)}</span> : null}
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
