"use client";
import Link from "next/link";
import { api } from "@/lib/api";
import { ErrorBox, Loading, PageHeader, useAction, useApi } from "@/components/ui";

type Featured = { id: string; placement: string; position: number; startsAt: string; endsAt: string | null; drama: { id: string; title: string; status: string } };

export default function FeaturedPage() {
  const { data, error, loading, reload } = useApi<Featured[]>("/v1/admin/featured");
  const { run, busy } = useAction();
  return (
    <div>
      <PageHeader title="Portada" subtitle="Dramas destacados en la cabecera de la página de inicio. Para añadir uno, ábrelo en «Dramas» y pulsa «Destacar en portada»." />
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && (
        data.length === 0 ? <p className="card text-mist">No hay dramas destacados. La portada mostrará el más reciente.</p> : (
          <div className="card p-0">
            <table className="table">
              <thead><tr><th>Posición</th><th>Drama</th><th>Ubicación</th><th>Desde</th><th>Hasta</th><th /></tr></thead>
              <tbody>
                {data.map((f) => (
                  <tr key={f.id}>
                    <td className="tabular-nums">{f.position}</td>
                    <td><Link href={`/dramas/${f.drama.id}`} className="font-semibold hover:text-coral">{f.drama.title}</Link>{f.drama.status !== "published" && <span className="ml-2 text-xs text-amber">(no publicado: no se muestra)</span>}</td>
                    <td className="font-mono text-xs">{f.placement}</td>
                    <td className="text-xs text-mist">{new Date(f.startsAt).toLocaleDateString("es")}</td>
                    <td className="text-xs text-mist">{f.endsAt ? new Date(f.endsAt).toLocaleDateString("es") : "Sin fin"}</td>
                    <td className="text-right"><button className="btn-danger" disabled={busy} onClick={() => run(() => api(`/v1/admin/featured/${f.id}`, { method: "DELETE" }).then(reload), "Quitado de la portada")}>Quitar</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  );
}
