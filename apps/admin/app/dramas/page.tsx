"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, slugify } from "@/lib/api";
import { Badge, ErrorBox, Field, Loading, Modal, PageHeader, Pager, type Paginated, useAction, useApi, useCan } from "@/components/ui";

type Row = {
  id: string; slug: string; title: string; status: string; publishedEpisodeCount: number; seasonCount: number;
  updatedAt: string; rightsHolder: string | null; poster: { url: string } | null;
};

export default function DramasPage() {
  const can = useCan();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const params = new URLSearchParams({ page: String(page), pageSize: "24" });
  if (q) params.set("q", q);
  if (status) params.set("status", status);
  const { data, error, loading } = useApi<Paginated<Row>>(`/v1/admin/dramas?${params}`);
  const { run, busy } = useAction();

  async function create(form: FormData) {
    const title = String(form.get("title") ?? "").trim();
    let id = "";
    const ok = await run(async () => {
      const d = await api<{ id: string }>("/v1/admin/dramas", {
        body: { title, slug: String(form.get("slug") || slugify(title)), synopsis: String(form.get("synopsis") ?? "").trim() },
      });
      id = d.id;
    }, "Drama creado como borrador");
    if (ok) router.push(`/dramas/${id}`);
  }

  return (
    <div>
      <PageHeader
        title="Dramas"
        subtitle="Un drama solo se publica si tiene póster, sinopsis, titular de derechos y al menos un capítulo publicado."
        actions={can("drama.create") && <button className="btn-primary" onClick={() => setCreating(true)}>Nuevo drama</button>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="Buscar por título…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Buscar" />
        <select className="input w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="draft">Borrador</option>
          <option value="published">Publicado</option>
          <option value="archived">Archivado</option>
        </select>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <p className="card text-center text-mist">No hay dramas{q || status ? " con esos filtros" : " todavía"}.</p>
      ) : (
        data && (
          <div className="card overflow-x-auto p-0">
            <table className="table">
              <thead>
                <tr><th className="w-14" /><th>Título</th><th>Estado</th><th className="text-right">Capítulos</th><th>Derechos</th><th>Actualizado</th></tr>
              </thead>
              <tbody>
                {data.items.map((d) => (
                  <tr key={d.id} className="hover:bg-white/[0.03]">
                    <td>
                      {d.poster ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.poster.url} alt="" className="h-14 w-10 rounded object-cover" />
                      ) : (
                        <div className="h-14 w-10 rounded bg-plum" />
                      )}
                    </td>
                    <td>
                      <Link href={`/dramas/${d.id}`} className="font-semibold hover:text-coral">{d.title}</Link>
                      <p className="font-mono text-xs text-mist">{d.slug}</p>
                    </td>
                    <td><Badge status={d.status} /></td>
                    <td className="text-right tabular-nums">{d.publishedEpisodeCount}</td>
                    <td className="text-mist">{d.rightsHolder ?? <span className="text-amber">Sin indicar</span>}</td>
                    <td className="text-mist">{new Date(d.updatedAt).toLocaleDateString("es")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      {creating && (
        <Modal title="Nuevo drama" onClose={() => setCreating(false)}>
          <form action={create} className="space-y-4">
            <Field label="Título"><input name="title" required maxLength={200} className="input" autoFocus /></Field>
            <Field label="Slug (URL)" hint="Si lo dejas vacío se genera a partir del título."><input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={120} className="input font-mono" /></Field>
            <Field label="Sinopsis corta"><textarea name="synopsis" required maxLength={600} rows={3} className="input" /></Field>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setCreating(false)}>Cancelar</button>
              <button className="btn-primary" disabled={busy}>Crear borrador</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
