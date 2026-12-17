import Link from "next/link";
import type { Metadata } from "next";
import type { DramaCard as Card, Paginated } from "@tramia/contracts";
import { DramaCard } from "@/components/DramaCard";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = { title: "Catálogo" };

type Taxon = { id: number; slug: string; name: string };
type Search = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function CatalogPage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const q = one(sp.q)?.slice(0, 100);
  const genre = one(sp.genero);
  const category = one(sp.categoria);
  const sort = one(sp.orden) === "popular" ? "popular" : one(sp.orden) === "titulo" ? "title" : "recent";
  const page = Math.max(1, Number(one(sp.pagina)) || 1);

  const params = new URLSearchParams({ page: String(page), pageSize: "24", sort });
  if (q) params.set("q", q);
  if (genre) params.set("genre", genre);
  if (category) params.set("category", category);

  const [result, genres, categories] = await Promise.all([
    apiGet<Paginated<Card>>(`/v1/dramas?${params}`),
    apiGet<Taxon[]>("/v1/genres"),
    apiGet<Taxon[]>("/v1/categories"),
  ]);
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));

  const href = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged = { q, genero: genre, categoria: category, orden: one(sp.orden), ...changes };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const s = next.toString();
    return s ? `/catalogo?${s}` : "/catalogo";
  };

  const chip = (active: boolean) =>
    `shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold transition ${active ? "bg-coral text-ink" : "bg-white/5 text-mist hover:bg-white/10 hover:text-white"}`;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold sm:text-3xl">{q ? `Resultados para «${q}»` : "Catálogo"}</h1>
          <p className="text-sm text-mist">{result.total} {result.total === 1 ? "drama" : "dramas"}</p>
        </div>
        <form action="/catalogo" className="flex gap-2">
          {genre && <input type="hidden" name="genero" value={genre} />}
          <label htmlFor="q-catalogo" className="sr-only">Buscar</label>
          <input id="q-catalogo" name="q" defaultValue={q} placeholder="Título, sinopsis…" className="w-56 rounded-full border border-line bg-night px-4 py-2 text-sm focus:border-coral focus:outline-none" />
          <button className="rounded-full bg-white/10 px-4 py-2 text-sm font-bold hover:bg-white/20">Buscar</button>
        </form>
      </div>

      <div className="space-y-3">
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          <Link href={href({ genero: undefined, pagina: undefined })} className={chip(!genre)}>Todos</Link>
          {genres.map((g) => (
            <Link key={g.slug} href={href({ genero: g.slug, pagina: undefined })} className={chip(genre === g.slug)}>{g.name}</Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {categories.map((c) => (
            <Link key={c.slug} href={href({ categoria: category === c.slug ? undefined : c.slug, pagina: undefined })} className={chip(category === c.slug)}>{c.name}</Link>
          ))}
          {!q && (
            <span className="ml-auto flex gap-2">
              <Link href={href({ orden: undefined })} className={chip(sort === "recent")}>Recientes</Link>
              <Link href={href({ orden: "popular" })} className={chip(sort === "popular")}>Populares</Link>
              <Link href={href({ orden: "titulo" })} className={chip(sort === "title")}>A-Z</Link>
            </span>
          )}
        </div>
      </div>

      {result.items.length === 0 ? (
        <p className="py-20 text-center text-mist">No hay dramas con esos filtros.</p>
      ) : (
        <div className="grid grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {result.items.map((d) => (
            <DramaCard key={d.id} drama={d} />
          ))}
        </div>
      )}

      {pages > 1 && (
        <nav className="flex items-center justify-center gap-3 pt-4" aria-label="Paginación">
          {page > 1 && <Link href={href({ pagina: String(page - 1) })} className="rounded-full bg-white/10 px-4 py-2 text-sm font-bold">Anterior</Link>}
          <span className="text-sm text-mist">Página {page} de {pages}</span>
          {page < pages && <Link href={href({ pagina: String(page + 1) })} className="rounded-full bg-white/10 px-4 py-2 text-sm font-bold">Siguiente</Link>}
        </nav>
      )}
    </div>
  );
}
