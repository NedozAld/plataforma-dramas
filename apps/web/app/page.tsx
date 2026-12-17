import Link from "next/link";
import type { DramaCard, ImageRef } from "@tramia/contracts";
import { DramaRow, Poster } from "@/components/DramaCard";
import { ContinueWatching } from "@/components/ContinueWatching";
import { apiGet } from "@/lib/api";

type Home = {
  hero: (DramaCard & { backdrop: ImageRef | null })[];
  rows: { title: string; href: string; items: DramaCard[] }[];
};

export default async function HomePage() {
  const home = await apiGet<Home>("/v1/home");
  const hero = home.hero[0] ?? home.rows[0]?.items[0];

  return (
    <div className="space-y-10 pb-8">
      {hero ? (
        <section className="relative isolate overflow-hidden">
          <div className="absolute inset-0 -z-10">
            {"backdrop" in hero && hero.backdrop ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={hero.backdrop.url} alt="" className="h-full w-full object-cover opacity-40" />
            ) : (
              <div className="h-full w-full bg-[radial-gradient(ellipse_at_top_left,#ff5a5f33,transparent_60%),radial-gradient(ellipse_at_bottom_right,#a78bfa33,transparent_60%)]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/70 to-ink/20" />
          </div>
          <div className="mx-auto flex max-w-7xl items-end gap-6 px-4 pb-10 pt-16 sm:pt-28">
            <div className="hidden w-44 shrink-0 overflow-hidden rounded-2xl shadow-2xl ring-1 ring-white/10 sm:block md:w-56">
              <div className="aspect-[2/3]">
                <Poster drama={hero} />
              </div>
            </div>
            <div className="max-w-xl space-y-4">
              <p className="text-sm font-bold uppercase tracking-widest text-amber">Destacado</p>
              <h1 className="text-3xl font-extrabold leading-tight sm:text-5xl">{hero.title}</h1>
              <p className="line-clamp-3 text-mist sm:text-lg">{hero.synopsis}</p>
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                {hero.genres.map((g) => (
                  <span key={g.slug} className="rounded-full bg-white/10 px-3 py-1">{g.name}</span>
                ))}
                <span className="rounded-full bg-white/10 px-3 py-1">{hero.episodeCount} capítulos</span>
              </div>
              <div className="flex gap-3 pt-2">
                <Link href={`/drama/${hero.slug}?reproducir=1`} className="inline-flex items-center gap-2 rounded-full bg-coral px-6 py-3 font-bold text-ink hover:bg-coral-dark">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
                  Ver ahora
                </Link>
                <Link href={`/drama/${hero.slug}`} className="rounded-full bg-white/10 px-6 py-3 font-bold hover:bg-white/20">
                  Más información
                </Link>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="mx-auto max-w-3xl px-4 py-24 text-center">
          <h1 className="text-3xl font-extrabold">Pronto habrá historias aquí</h1>
          <p className="mt-3 text-mist">Todavía no hay dramas publicados. Publícalos desde el panel de administración.</p>
        </section>
      )}

      <div className="mx-auto max-w-7xl space-y-10">
        <ContinueWatching />
        {home.rows.map((r) => (
          <DramaRow key={r.title} {...r} />
        ))}
      </div>
    </div>
  );
}
