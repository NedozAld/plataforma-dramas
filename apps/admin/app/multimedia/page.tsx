"use client";
import { useState } from "react";
import { api, upload } from "@/lib/api";
import { Badge, ErrorBox, Loading, PageHeader, Pager, type Paginated, useAction, useApi, useCan } from "@/components/ui";

type Asset = {
  id: string; kind: string; status: string; originalFilename: string | null; width: number | null; height: number | null; durationSeconds: number | null;
  errorMessage: string | null; createdAt: string; files: { role: string; height: number | null; url: string | null }[]; jobs: { status: string; progress: number; error: string | null }[];
};

export default function MediaPage() {
  const can = useCan();
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(1);
  const [pct, setPct] = useState<number | null>(null);
  const { data, error, loading, reload } = useApi<Paginated<Asset>>(`/v1/admin/media?page=${page}&pageSize=24${kind ? `&kind=${kind}` : ""}`);
  const { run, busy } = useAction();

  async function send(file: File) {
    setPct(0);
    await run(() => upload(file, setPct).then(reload), file.type.startsWith("video/") ? "Vídeo subido. Se está convirtiendo a HLS." : "Imagen subida");
    setPct(null);
  }

  return (
    <div>
      <PageHeader
        title="Multimedia"
        subtitle="Imágenes y vídeos propios. Los vídeos se convierten a HLS (360p a 1080p) en segundo plano."
        actions={
          can("media.upload") && (
            <label className="btn-primary cursor-pointer">
              {pct === null ? "Subir archivo" : `Subiendo… ${pct} %`}
              <input type="file" className="sr-only" disabled={pct !== null} accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/quicktime,video/webm,video/x-matroska"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); e.target.value = ""; }} />
            </label>
          )
        }
      />
      <div className="mb-4 flex gap-2">
        {[["", "Todo"], ["video", "Vídeos"], ["image", "Imágenes"]].map(([k, l]) => (
          <button key={k} onClick={() => { setKind(k!); setPage(1); }} className={kind === k ? "btn-primary" : "btn-ghost"}>{l}</button>
        ))}
        <button className="btn-ghost ml-auto" onClick={reload}>Actualizar</button>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && (
        <div className="card overflow-x-auto p-0">
          <table className="table">
            <thead><tr><th className="w-20" /><th>Archivo</th><th>Estado</th><th>Detalles</th><th>Subido</th><th /></tr></thead>
            <tbody>
              {data.items.map((a) => {
                const job = a.jobs[0];
                const thumb = a.kind === "image" ? a.files.find((f) => f.role === "original")?.url : null;
                return (
                  <tr key={a.id}>
                    <td>
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumb} alt="" className="h-12 w-16 rounded object-cover" />
                      ) : (
                        <div className="flex h-12 w-16 items-center justify-center rounded bg-plum text-xs text-mist">{a.kind === "video" ? "Vídeo" : "—"}</div>
                      )}
                    </td>
                    <td><p className="max-w-xs truncate font-semibold">{a.originalFilename ?? a.id}</p><p className="font-mono text-xs text-mist">{a.id}</p></td>
                    <td>
                      <Badge status={a.status} />
                      {job && job.status === "running" && <p className="mt-1 text-xs text-amber">{job.progress} %</p>}
                      {(a.errorMessage || job?.error) && <p className="mt-1 max-w-xs truncate text-xs text-red-300" title={a.errorMessage ?? job?.error ?? ""}>{a.errorMessage ?? job?.error}</p>}
                    </td>
                    <td className="text-xs text-mist">
                      {a.width && a.height ? `${a.width}×${a.height}` : ""}
                      {a.durationSeconds ? ` · ${Math.round(a.durationSeconds)} s` : ""}
                      {a.kind === "video" && a.files.some((f) => f.role === "hls_variant") && <><br />{a.files.filter((f) => f.role === "hls_variant").map((f) => `${f.height}p`).join(" · ")}</>}
                    </td>
                    <td className="text-xs text-mist">{new Date(a.createdAt).toLocaleString("es")}</td>
                    <td className="text-right">
                      {a.status === "failed" && a.kind === "video" && can("media.manage") && (
                        <button className="btn-ghost" disabled={busy} onClick={() => run(() => api(`/v1/admin/media/${a.id}/retry`, { method: "POST" }).then(reload), "Reintentando la conversión")}>Reintentar</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </div>
  );
}
