import Link from "next/link";
import type { DramaCard as Card } from "@tramia/contracts";

export function Poster({ drama, className = "" }: { drama: Pick<Card, "poster" | "title">; className?: string }) {
  return drama.poster ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={drama.poster.url} alt={drama.poster.alt ?? drama.title} loading="lazy" className={`h-full w-full object-cover ${className}`} />
  ) : (
    <div className={`flex h-full w-full items-center justify-center bg-gradient-to-br from-plum to-night p-3 text-center text-sm font-bold text-mist ${className}`}>
      {drama.title}
    </div>
  );
}

export function DramaCard({ drama }: { drama: Card }) {
  return (
    <Link href={`/drama/${drama.slug}`} className="group block w-full">
      <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-night ring-1 ring-white/5 transition group-hover:ring-coral/60">
        <Poster drama={drama} className="transition duration-300 group-hover:scale-105" />
        {drama.episodeCount > 0 && (
          <span className="absolute bottom-2 left-2 rounded-md bg-ink/80 px-2 py-0.5 text-xs font-semibold">
            {drama.episodeCount} cap.
          </span>
        )}
      </div>
      <h3 className="mt-2 line-clamp-2 text-sm font-semibold leading-snug group-hover:text-coral">{drama.title}</h3>
      {drama.genres[0] && <p className="text-xs text-mist">{drama.genres[0].name}</p>}
    </Link>
  );
}

export function DramaRow({ title, href, items }: { title: string; href?: string; items: Card[] }) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between px-4">
        <h2 className="text-lg font-bold sm:text-xl">{title}</h2>
        {href && <Link href={href} className="text-sm font-semibold text-mist hover:text-coral">Ver todo</Link>}
      </div>
      <div className="no-scrollbar flex snap-x gap-3 overflow-x-auto px-4 pb-2">
        {items.map((d) => (
          <div key={d.id} className="w-32 shrink-0 snap-start sm:w-40">
            <DramaCard drama={d} />
          </div>
        ))}
      </div>
    </section>
  );
}
