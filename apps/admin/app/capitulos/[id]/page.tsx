"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { api, upload } from "@/lib/api";
import { Badge, ErrorBox, Field, Loading, Modal, PageHeader, type Paginated, useAction, useApi, useCan } from "@/components/ui";

type Source = {
  id: string; sourceType: "own" | "external"; provider: string; sourceUrl: string | null; mediaFileId: string | null; format: string;
  quality: string; label: string | null; isActive: boolean; priority: number; lastErrorAt: string | null; assetStatus: string | null; assetId: string | null;
};
type Episode = {
  id: string; episodeNumber: number; title: string | null; synopsis: string | null; durationSeconds: number | null; thumbnailAssetId: string | null;
  status: string; season: { id: string; seasonNumber: number; drama: { id: string; title: string; slug: string; status: string } }; sources: Source[];
};
type MediaFile = { id: string; role: string; format: string; height: number | null };
type Asset = { id: string; kind: string; status: string; originalFilename: string | null; durationSeconds: number | null; errorMessage: string | null; files: MediaFile[]; jobs: { status: string; progress: number }[] };

/** Archivo reproducible de un asset propio: el máster HLS si existe, si no el MP4 original. */
const playableFile = (a: Asset) => a.files.find((f) => f.role === "hls_master") ?? a.files.find((f) => f.role === "original" && f.format === "mp4");

export default function EpisodePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const can = useCan();
  const { data: ep, error, loading, reload } = useApi<Episode>(`/v1/admin/episodes/${id}`);
  const { run, busy } = useAction();
  const [adding, setAdding] = useState<null | "upload" | "library" | "external">(null);

  if (loading && !ep) return <Loading />;
  if (!ep) return <ErrorBox error={error} />;
  const drama = ep.season.drama;

  async function save(f: FormData) {
    const s = (k: string) => String(f.get(k) ?? "").trim() || null;
    await run(
      () => api(`/v1/admin/episodes/${id}`, { method: "PUT", body: { episodeNumber: Number(f.get("n")), title: s("title"), synopsis: s("synopsis"), durationSeconds: s("duration") ? Number(s("duration")) : null, thumbnailAssetId: ep!.thumbnailAssetId } }).then(reload),
      "Capítulo guardado",
    );
  }

  const post = (path: string, ok: string, method = "POST", confirmText?: string) => async () => {
    if (confirmText && !confirm(confirmText)) return;
    await run(() => api(path, { method }).then(reload), ok);
  };

  async function move(idx: number, dir: -1 | 1) {
    const ids = ep!.sources.map((s) => s.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j]!, ids[idx]!];
    await run(() => api(`/v1/admin/episodes/${id}/sources/order`, { method: "PUT", body: { sourceIds: ids } }).then(reload), "Prioridad actualizada");
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-mist">
        <Link href="/dramas" className="hover:text-white">Dramas</Link> / <Link href={`/dramas/${drama.id}`} className="hover:text-white">{drama.title}</Link> / Temporada {ep.season.seasonNumber}
      </p>
      <PageHeader
        title={`Capítulo ${ep.episodeNumber}${ep.title && ep.title !== `Capítulo ${ep.episodeNumber}` ? ` · ${ep.title}` : ""}`}
        subtitle={<Badge status={ep.status} />}
        actions={
          <>
            {can("episode.publish") && ep.status !== "published" && (
              <button className="btn-primary" disabled={busy} onClick={post(`/v1/admin/episodes/${id}/publish`, "Capítulo publicado")}>Publicar</button>
            )}
            {can("episode.publish") && ep.status === "published" && (
              <button className="btn-ghost" disabled={busy} onClick={post(`/v1/admin/episodes/${id}/unpublish`, "Capítulo retirado", "POST", "¿Retirar este capítulo de la web?")}>Despublicar</button>
            )}
            {can("episode.update") && ep.status !== "published" && (
              <button className="btn-danger" disabled={busy} onClick={async () => {
                if (!confirm("¿Eliminar este capítulo? No se puede deshacer.")) return;
                if (await run(() => api(`/v1/admin/episodes/${id}`, { method: "DELETE" }), "Capítulo eliminado")) window.location.href = `/dramas/${drama.id}`;
              }}>Eliminar</button>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <form action={save} className="card space-y-4" key={ep.id + ep.episodeNumber}>
          <h2 className="font-bold">Datos</h2>
          <fieldset disabled={!can("episode.update")} className="space-y-4">
            <Field label="Número"><input name="n" type="number" min={1} defaultValue={ep.episodeNumber} required className="input" /></Field>
            <Field label="Título"><input name="title" defaultValue={ep.title ?? ""} maxLength={200} className="input" /></Field>
            <Field label="Sinopsis"><textarea name="synopsis" defaultValue={ep.synopsis ?? ""} rows={3} className="input" /></Field>
            <Field label="Duración (segundos)" hint="Se rellena sola al procesar un vídeo propio."><input name="duration" type="number" min={1} defaultValue={ep.durationSeconds ?? ""} className="input" /></Field>
          </fieldset>
          {can("episode.update") && <div className="flex justify-end"><button className="btn-primary" disabled={busy}>Guardar</button></div>}
        </form>

        <section className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold">Fuentes de vídeo</h2>
              <p className="text-xs text-mist">Se prueban en orden. Si una falla, el reproductor pasa a la siguiente.</p>
            </div>
            {can("source.manage") && (
              <div className="flex flex-wrap gap-2">
                <button className="btn-primary" onClick={() => setAdding("upload")}>Subir vídeo</button>
                <button className="btn-ghost" onClick={() => setAdding("library")}>Desde multimedia</button>
                <button className="btn-ghost" onClick={() => setAdding("external")}>URL externa</button>
              </div>
            )}
          </div>
          {ep.sources.length === 0 ? (
            <p className="rounded-xl border border-amber/30 bg-amber/10 px-4 py-3 text-sm text-amber">Este capítulo no tiene fuentes. Necesita al menos una activa para publicarse.</p>
          ) : (
            <ol className="space-y-2">
              {ep.sources.map((s, i) => (
                <li key={s.id} className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 ${s.isActive ? "border-line/70" : "border-line/30 opacity-60"}`}>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-sm font-bold">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">
                      {s.sourceType === "own" ? "Vídeo propio" : s.provider} · {s.format.toUpperCase()} · {s.quality}
                      {s.label && <span className="text-mist"> · {s.label}</span>}
                    </p>
                    <p className="truncate font-mono text-xs text-mist">{s.sourceType === "own" ? `asset ${s.assetId} (${s.assetStatus})` : s.sourceUrl}</p>
                    {s.lastErrorAt && <p className="text-xs text-amber">Último error: {new Date(s.lastErrorAt).toLocaleString("es")}</p>}
                  </div>
                  {can("source.manage") && (
                    <div className="flex gap-1">
                      <button className="btn-ghost px-2" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label="Subir prioridad">↑</button>
                      <button className="btn-ghost px-2" disabled={busy || i === ep.sources.length - 1} onClick={() => move(i, 1)} aria-label="Bajar prioridad">↓</button>
                      <button className="btn-ghost" disabled={busy} onClick={() => run(() => api(`/v1/admin/sources/${s.id}`, { method: "PATCH", body: { isActive: !s.isActive } }).then(reload), s.isActive ? "Fuente desactivada" : "Fuente activada")}>
                        {s.isActive ? "Desactivar" : "Activar"}
                      </button>
                      <button className="btn-danger" disabled={busy} onClick={post(`/v1/admin/sources/${s.id}`, "Fuente eliminada", "DELETE", "¿Eliminar esta fuente?")}>Eliminar</button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {adding === "upload" && <UploadSource episodeId={id} onClose={() => setAdding(null)} onDone={reload} />}
      {adding === "library" && <LibrarySource episodeId={id} onClose={() => setAdding(null)} onDone={reload} />}
      {adding === "external" && <ExternalSource episodeId={id} onClose={() => setAdding(null)} onDone={reload} />}
    </div>
  );
}

async function addOwnSource(episodeId: string, asset: Asset) {
  const file = playableFile(asset);
  if (!file) throw new Error("El vídeo todavía no tiene un archivo reproducible");
  await api(`/v1/admin/episodes/${episodeId}/sources`, { body: { sourceType: "own", mediaFileId: file.id, format: file.format === "hls" ? "hls" : "mp4", quality: "auto" } });
}

function UploadSource({ episodeId, onClose, onDone }: { episodeId: string; onClose: () => void; onDone: () => void }) {
  const { run } = useAction();
  const [pct, setPct] = useState<number | null>(null);
  const [asset, setAsset] = useState<Asset | null>(null);
  const [error, setError] = useState("");

  // Espera a que termine la conversión a HLS y crea la fuente.
  useEffect(() => {
    if (!asset || asset.status === "ready" || asset.status === "failed") return;
    const t = setInterval(async () => {
      const a = await api<Asset>(`/v1/admin/media/${asset.id}`).catch(() => null);
      if (a) setAsset(a);
    }, 3000);
    return () => clearInterval(t);
  }, [asset]);

  useEffect(() => {
    if (asset?.status !== "ready") return;
    void run(() => addOwnSource(episodeId, asset), "Vídeo procesado y añadido como fuente").then((ok) => {
      if (ok) {
        onDone();
        onClose();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset?.status]);

  async function start(file: File) {
    setError("");
    setPct(0);
    try {
      setAsset(await upload<Asset>(file, setPct));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al subir");
      setPct(null);
    }
  }

  const job = asset?.jobs[0];
  return (
    <Modal title="Subir vídeo" onClose={onClose}>
      {!asset ? (
        <div className="space-y-4">
          <p className="text-sm text-mist">MP4, MOV, WebM o MKV. Se convierte automáticamente a HLS en varias calidades. Solo sube vídeos cuyos derechos tengas.</p>
          {pct === null ? (
            <label className="btn-primary w-full cursor-pointer py-3">
              Elegir archivo
              <input type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void start(f); }} />
            </label>
          ) : (
            <div>
              <p className="mb-2 text-sm">Subiendo… {pct} %</p>
              <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-coral transition-all" style={{ width: `${pct}%` }} /></div>
            </div>
          )}
          <ErrorBox error={error} />
        </div>
      ) : asset.status === "failed" ? (
        <ErrorBox error={`No se pudo procesar el vídeo: ${asset.errorMessage ?? "error desconocido"}`} />
      ) : (
        <div className="space-y-3">
          <p className="text-sm">Procesando «{asset.originalFilename}»… <Badge status={asset.status} /></p>
          <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-amber transition-all" style={{ width: `${job?.progress ?? 5}%` }} /></div>
          <p className="text-xs text-mist">Puedes cerrar esta ventana: el vídeo seguirá procesándose y podrás añadirlo después desde «Desde multimedia».</p>
        </div>
      )}
    </Modal>
  );
}

function LibrarySource({ episodeId, onClose, onDone }: { episodeId: string; onClose: () => void; onDone: () => void }) {
  const { data, loading } = useApi<Paginated<Asset>>("/v1/admin/media?kind=video&status=ready&pageSize=50");
  const { run, busy } = useAction();
  return (
    <Modal title="Elegir vídeo procesado" onClose={onClose}>
      {loading ? <Loading /> : !data?.items.length ? (
        <p className="text-sm text-mist">No hay vídeos listos. Sube uno primero.</p>
      ) : (
        <ul className="max-h-96 space-y-2 overflow-y-auto">
          {data.items.map((a) => (
            <li key={a.id}>
              <button disabled={busy} className="w-full rounded-xl border border-line/60 px-4 py-3 text-left hover:border-coral" onClick={async () => {
                if (await run(() => addOwnSource(episodeId, a), "Fuente añadida")) { onDone(); onClose(); }
              }}>
                <p className="text-sm font-semibold">{a.originalFilename ?? a.id}</p>
                <p className="text-xs text-mist">{a.durationSeconds ? `${Math.round(a.durationSeconds)} s · ` : ""}{a.files.filter((f) => f.role === "hls_variant").map((f) => `${f.height}p`).join(", ") || "MP4"}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function ExternalSource({ episodeId, onClose, onDone }: { episodeId: string; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  return (
    <Modal title="Fuente externa" onClose={onClose}>
      <form
        className="space-y-4"
        action={async (f) => {
          const ok = await run(
            () => api(`/v1/admin/episodes/${episodeId}/sources`, {
              body: { sourceType: "external", provider: String(f.get("provider")), sourceUrl: String(f.get("url")), format: String(f.get("format")), quality: String(f.get("quality")), label: String(f.get("label") || "") || null },
            }),
            "Fuente externa añadida",
          );
          if (ok) { onDone(); onClose(); }
        }}
      >
        <p className="text-sm text-mist">Solo URLs HTTPS de hosts autorizados en Ajustes → «Hosts de vídeo externos», y solo de contenido con derechos.</p>
        <Field label="URL"><input name="url" type="url" required pattern="https://.*" placeholder="https://cdn.ejemplo.com/video/master.m3u8" className="input font-mono" /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Proveedor"><input name="provider" required maxLength={40} defaultValue="cdn" className="input" /></Field>
          <Field label="Formato"><select name="format" className="input"><option value="hls">HLS</option><option value="mp4">MP4</option></select></Field>
          <Field label="Calidad"><select name="quality" className="input">{["auto", "1080p", "720p", "540p", "480p", "360p"].map((q) => <option key={q}>{q}</option>)}</select></Field>
        </div>
        <Field label="Etiqueta (opcional)"><input name="label" maxLength={40} className="input" /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={busy}>Añadir</button></div>
      </form>
    </Modal>
  );
}
