"use client";
import Link from "next/link";
import { use, useState } from "react";
import { api, upload } from "@/lib/api";
import { Badge, ErrorBox, Field, Loading, Modal, PageHeader, useAction, useApi, useCan } from "@/components/ui";

type Img = { url: string } | null;
type Episode = { id: string; episodeNumber: number; title: string | null; durationSeconds: number | null; status: string; activeSources: number };
type Season = { id: string; seasonNumber: number; title: string | null; status: string; episodes: Episode[] };
type Drama = {
  id: string; slug: string; title: string; originalTitle: string | null; synopsis: string; description: string | null;
  countryCode: string | null; releaseYear: number | null; orientation: "vertical" | "horizontal"; maturity: "all" | "r13" | "r16" | "r18";
  rightsHolder: string | null; licenseReference: string | null; licenseExpiresAt: string | null; status: string;
  genres: { id: number; name: string; isPrimary: boolean }[]; categories: { id: number; name: string }[];
  images: { id: string; kind: string; image: Img; assetId: string }[]; seasons: Season[];
};
type Taxon = { id: number; name: string; isActive: boolean };

export default function DramaEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const can = useCan();
  const { data: d, error, loading, reload } = useApi<Drama>(`/v1/admin/dramas/${id}`);
  const { data: genres } = useApi<Taxon[]>("/v1/admin/genres");
  const { data: categories } = useApi<Taxon[]>("/v1/admin/categories");
  const { run, busy } = useAction();
  const [newSeason, setNewSeason] = useState(false);
  const [newEpisodeFor, setNewEpisodeFor] = useState<Season | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);

  if (loading && !d) return <Loading />;
  if (!d) return <ErrorBox error={error} />;

  const canEdit = can("drama.update");
  const poster = d.images.find((i) => i.kind === "poster");
  const backdrop = d.images.find((i) => i.kind === "backdrop");

  async function save(form: FormData) {
    const str = (k: string) => {
      const v = String(form.get(k) ?? "").trim();
      return v === "" ? null : v;
    };
    const genreIds = form.getAll("genreIds").map(Number);
    const primary = Number(form.get("primaryGenreId")) || null;
    await run(
      () =>
        api(`/v1/admin/dramas/${id}`, {
          method: "PUT",
          body: {
            slug: str("slug"), title: str("title"), originalTitle: str("originalTitle"), synopsis: str("synopsis"), description: str("description"),
            countryCode: str("countryCode")?.toUpperCase() ?? null, releaseYear: str("releaseYear") ? Number(str("releaseYear")) : null,
            orientation: str("orientation"), maturity: str("maturity"), rightsHolder: str("rightsHolder"), licenseReference: str("licenseReference"),
            licenseExpiresAt: str("licenseExpiresAt"), genreIds, primaryGenreId: primary && genreIds.includes(primary) ? primary : genreIds[0] ?? null,
            categoryIds: form.getAll("categoryIds").map(Number),
          },
        }).then(reload),
      "Cambios guardados",
    );
  }

  async function setImage(kind: "poster" | "backdrop", file: File) {
    setUploading(kind);
    await run(async () => {
      const asset = await upload<{ id: string }>(file);
      await api(`/v1/admin/dramas/${id}/images`, { body: { assetId: asset.id, kind, altText: kind === "poster" ? d!.title : null } });
      await reload();
    }, kind === "poster" ? "Póster actualizado" : "Fondo actualizado");
    setUploading(null);
  }

  const action = (path: string, ok: string, confirmText?: string) => async () => {
    if (confirmText && !confirm(confirmText)) return;
    await run(() => api(path, { method: "POST" }).then(reload), ok);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={d.title}
        subtitle={<span className="flex items-center gap-2"><Badge status={d.status} /> <span className="font-mono">/{d.slug}</span></span>}
        actions={
          <>
            {d.status === "published" && (
              <a className="btn-ghost" href={`${process.env.NEXT_PUBLIC_WEB_URL ?? "http://localhost:3000"}/drama/${d.slug}`} target="_blank" rel="noreferrer">Ver en la web ↗</a>
            )}
            {can("drama.feature") && d.status === "published" && (
              <button className="btn-ghost" disabled={busy} onClick={() => run(() => api("/v1/admin/featured", { body: { dramaId: id, placement: "home_hero" } }), "Destacado en la portada")}>Destacar en portada</button>
            )}
            {can("drama.publish") && d.status !== "published" && (
              <button className="btn-primary" disabled={busy} onClick={action(`/v1/admin/dramas/${id}/publish`, "Drama publicado")}>Publicar</button>
            )}
            {can("drama.publish") && d.status === "published" && (
              <button className="btn-ghost" disabled={busy} onClick={action(`/v1/admin/dramas/${id}/unpublish`, "Drama retirado", "¿Retirar el drama de la web? Pasará a borrador.")}>Despublicar</button>
            )}
            {can("drama.archive") && d.status !== "archived" && (
              <button className="btn-danger" disabled={busy} onClick={action(`/v1/admin/dramas/${id}/archive`, "Drama archivado", "¿Archivar el drama? Dejará de verse en la web.")}>Archivar</button>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
        <form action={save} className="card space-y-4" key={d.id + d.title + d.slug}>
          <h2 className="font-bold">Datos del drama</h2>
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
            <Field label="Título"><input name="title" defaultValue={d.title} required maxLength={200} className="input" /></Field>
            <Field label="Slug (URL)" hint="Si lo cambias, la URL anterior redirige a la nueva."><input name="slug" defaultValue={d.slug} required pattern="[a-z0-9]+(-[a-z0-9]+)*" className="input font-mono" /></Field>
            <Field label="Título original"><input name="originalTitle" defaultValue={d.originalTitle ?? ""} className="input" /></Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="País (ISO)"><input name="countryCode" defaultValue={d.countryCode ?? ""} maxLength={2} placeholder="MX" className="input uppercase" /></Field>
              <Field label="Año"><input name="releaseYear" type="number" min={1900} max={2100} defaultValue={d.releaseYear ?? ""} className="input" /></Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Sinopsis corta" hint="Máximo 600 caracteres. Aparece en tarjetas y en la ficha."><textarea name="synopsis" defaultValue={d.synopsis} required maxLength={600} rows={3} className="input" /></Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Descripción larga"><textarea name="description" defaultValue={d.description ?? ""} rows={4} className="input" /></Field>
            </div>
            <Field label="Formato">
              <select name="orientation" defaultValue={d.orientation} className="input">
                <option value="vertical">Vertical (9:16)</option>
                <option value="horizontal">Horizontal (16:9)</option>
              </select>
            </Field>
            <Field label="Clasificación">
              <select name="maturity" defaultValue={d.maturity} className="input">
                <option value="all">Todos los públicos</option>
                <option value="r13">+13</option>
                <option value="r16">+16</option>
                <option value="r18">+18</option>
              </select>
            </Field>
            <Field label="Titular de derechos" hint="Obligatorio para publicar."><input name="rightsHolder" defaultValue={d.rightsHolder ?? ""} className="input" /></Field>
            <Field label="Referencia de licencia"><input name="licenseReference" defaultValue={d.licenseReference ?? ""} className="input" /></Field>
            <Field label="Licencia caduca el" hint="Al caducar, el drama se despublica solo."><input name="licenseExpiresAt" type="date" defaultValue={d.licenseExpiresAt?.slice(0, 10) ?? ""} className="input" /></Field>
            <Field label="Género principal">
              <select name="primaryGenreId" defaultValue={d.genres.find((g) => g.isPrimary)?.id ?? ""} className="input">
                <option value="">—</option>
                {genres?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </Field>
            <div className="sm:col-span-2">
              <span className="label">Géneros</span>
              <div className="flex flex-wrap gap-2">
                {genres?.map((g) => (
                  <label key={g.id} className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-1.5 text-sm has-[:checked]:bg-lavender/20 has-[:checked]:text-lavender">
                    <input type="checkbox" name="genreIds" value={g.id} defaultChecked={d.genres.some((x) => x.id === g.id)} className="accent-lavender" />
                    {g.name}
                  </label>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <span className="label">Categorías</span>
              <div className="flex flex-wrap gap-2">
                {categories?.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-1.5 text-sm has-[:checked]:bg-amber/20 has-[:checked]:text-amber">
                    <input type="checkbox" name="categoryIds" value={c.id} defaultChecked={d.categories.some((x) => x.id === c.id)} className="accent-amber" />
                    {c.name}
                  </label>
                ))}
              </div>
            </div>
          </fieldset>
          {canEdit && <div className="flex justify-end"><button className="btn-primary" disabled={busy}>Guardar cambios</button></div>}
        </form>

        <div className="space-y-4">
          {([["poster", "Póster (2:3)", poster], ["backdrop", "Fondo (16:9)", backdrop]] as const).map(([kind, label, img]) => (
            <div key={kind} className="card space-y-3">
              <p className="label">{label}</p>
              <div className={`overflow-hidden rounded-lg bg-plum ${kind === "poster" ? "aspect-[2/3]" : "aspect-video"}`}>
                {img?.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={img.image.url} alt="" className="h-full w-full object-cover" />
                )}
              </div>
              {canEdit && (
                <label className="btn-ghost w-full cursor-pointer">
                  {uploading === kind ? "Subiendo…" : img ? "Cambiar imagen" : "Subir imagen"}
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" disabled={!!uploading}
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void setImage(kind, f); e.target.value = ""; }} />
                </label>
              )}
            </div>
          ))}
        </div>
      </div>

      <section className="card space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Temporadas y capítulos</h2>
          {can("season.manage") && <button className="btn-ghost" onClick={() => setNewSeason(true)}>Añadir temporada</button>}
        </div>
        {d.seasons.length === 0 && <p className="text-sm text-mist">Crea una temporada para empezar a añadir capítulos.</p>}
        {d.seasons.map((s) => (
          <div key={s.id} className="rounded-xl border border-line/60">
            <div className="flex flex-wrap items-center gap-3 border-b border-line/60 px-4 py-3">
              <p className="font-bold">Temporada {s.seasonNumber}{s.title ? `: ${s.title}` : ""}</p>
              <Badge status={s.status} />
              <div className="ml-auto flex gap-2">
                {can("season.manage") && (
                  <button className="btn-ghost" disabled={busy} onClick={action(`/v1/admin/seasons/${s.id}/${s.status === "published" ? "unpublish" : "publish"}`, s.status === "published" ? "Temporada retirada" : "Temporada publicada")}>
                    {s.status === "published" ? "Despublicar" : "Publicar"}
                  </button>
                )}
                {can("episode.create") && <button className="btn-primary" onClick={() => setNewEpisodeFor(s)}>Añadir capítulo</button>}
              </div>
            </div>
            {s.episodes.length === 0 ? (
              <p className="px-4 py-3 text-sm text-mist">Sin capítulos.</p>
            ) : (
              <table className="table">
                <thead><tr><th className="w-16">Nº</th><th>Título</th><th>Duración</th><th>Fuentes</th><th>Estado</th></tr></thead>
                <tbody>
                  {s.episodes.map((e) => (
                    <tr key={e.id} className="hover:bg-white/[0.03]">
                      <td className="font-bold tabular-nums">{e.episodeNumber}</td>
                      <td><Link href={`/capitulos/${e.id}`} className="font-semibold hover:text-coral">{e.title ?? `Capítulo ${e.episodeNumber}`}</Link></td>
                      <td className="text-mist tabular-nums">{e.durationSeconds ? `${Math.floor(e.durationSeconds / 60)}:${String(e.durationSeconds % 60).padStart(2, "0")}` : "—"}</td>
                      <td>{e.activeSources > 0 ? <span className="text-emerald-300">{e.activeSources} activa{e.activeSources > 1 ? "s" : ""}</span> : <span className="text-amber">Sin fuente</span>}</td>
                      <td><Badge status={e.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </section>

      {newSeason && (
        <Modal title="Nueva temporada" onClose={() => setNewSeason(false)}>
          <form
            action={async (f) => {
              const ok = await run(() => api(`/v1/admin/dramas/${id}/seasons`, { body: { seasonNumber: Number(f.get("n")), title: String(f.get("title") || "") || null } }).then(reload), "Temporada creada");
              if (ok) setNewSeason(false);
            }}
            className="space-y-4"
          >
            <Field label="Número"><input name="n" type="number" min={1} defaultValue={(d.seasons.at(-1)?.seasonNumber ?? 0) + 1} required className="input" /></Field>
            <Field label="Título (opcional)"><input name="title" maxLength={200} className="input" /></Field>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setNewSeason(false)}>Cancelar</button><button className="btn-primary" disabled={busy}>Crear</button></div>
          </form>
        </Modal>
      )}

      {newEpisodeFor && (
        <Modal title={`Nuevo capítulo · Temporada ${newEpisodeFor.seasonNumber}`} onClose={() => setNewEpisodeFor(null)}>
          <form
            action={async (f) => {
              let episodeId = "";
              const ok = await run(async () => {
                const ep = await api<{ id: string }>(`/v1/admin/seasons/${newEpisodeFor.id}/episodes`, {
                  body: { episodeNumber: Number(f.get("n")), title: String(f.get("title") || "") || null, synopsis: String(f.get("synopsis") || "") || null },
                });
                episodeId = ep.id;
              }, "Capítulo creado. Añade ahora su vídeo.");
              if (ok) window.location.href = `/capitulos/${episodeId}`;
            }}
            className="space-y-4"
          >
            <Field label="Número"><input name="n" type="number" min={1} defaultValue={(newEpisodeFor.episodes.at(-1)?.episodeNumber ?? 0) + 1} required className="input" /></Field>
            <Field label="Título (opcional)"><input name="title" maxLength={200} className="input" /></Field>
            <Field label="Sinopsis (opcional)"><textarea name="synopsis" rows={3} className="input" /></Field>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setNewEpisodeFor(null)}>Cancelar</button><button className="btn-primary" disabled={busy}>Crear y añadir vídeo</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
