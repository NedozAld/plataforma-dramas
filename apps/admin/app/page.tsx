"use client";
import Link from "next/link";
import { useState } from "react";
import { ErrorBox, Loading, PageHeader, useApi, useCan } from "@/components/ui";

type Dashboard = {
  content: { dramas: Record<string, number>; publishedEpisodes: number };
  users: { active: number; newInPeriod: number };
  playback: { qualifiedViews: number; completionRate: number; avgWatchMinutes: number };
  daily: { day: string; views: number; viewers: number; completions: number }[];
  topDramas: { drama_id: string; title: string; slug: string; views: number; completions: number }[];
  sourceErrors: { episode_id: string; errors: number }[];
};

const nf = new Intl.NumberFormat("es");

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card">
      <p className="text-xs font-semibold uppercase tracking-wide text-mist">{label}</p>
      <p className="mt-2 text-3xl font-extrabold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-mist">{hint}</p>}
    </div>
  );
}

export default function DashboardPage() {
  const can = useCan();
  const [days, setDays] = useState(30);
  const { data, error, loading } = useApi<Dashboard>(can("analytics.view") ? `/v1/admin/dashboard?days=${days}` : null);

  if (!can("analytics.view")) {
    return (
      <div>
        <PageHeader title="Bienvenido" subtitle="Usa el menú para gestionar el contenido." />
        <Link href="/dramas" className="btn-primary">Ir a dramas</Link>
      </div>
    );
  }
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;

  const max = Math.max(1, ...data.daily.map((d) => d.views));
  return (
    <div className="space-y-6">
      <PageHeader
        title="Resumen"
        subtitle="Vistas válidas: al menos 30 s vistos (o la mitad si el capítulo dura menos de 1 min). Los agregados se actualizan cada pocos minutos."
        actions={
          <select className="input w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Periodo">
            <option value={7}>Últimos 7 días</option>
            <option value={30}>Últimos 30 días</option>
            <option value={90}>Últimos 90 días</option>
          </select>
        }
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Vistas válidas" value={nf.format(data.playback.qualifiedViews)} />
        <Stat label="Finalización" value={`${Math.round(data.playback.completionRate * 100)} %`} hint="Capítulos vistos hasta el final" />
        <Stat label="Minutos por vista" value={data.playback.avgWatchMinutes.toFixed(1)} />
        <Stat label="Usuarios activos" value={nf.format(data.users.active)} hint={`${nf.format(data.users.newInPeriod)} nuevos en el periodo`} />
        <Stat label="Dramas publicados" value={nf.format(data.content.dramas.published ?? 0)} hint={`${data.content.dramas.draft ?? 0} en borrador`} />
        <Stat label="Capítulos publicados" value={nf.format(data.content.publishedEpisodes)} />
      </div>

      <section className="card">
        <h2 className="mb-4 font-bold">Vistas válidas por día</h2>
        {data.daily.length === 0 ? (
          <p className="py-8 text-center text-sm text-mist">Todavía no hay datos agregados en este periodo.</p>
        ) : (
          <div className="flex h-44 items-end gap-1" role="img" aria-label="Gráfico de vistas por día">
            {data.daily.map((d) => (
              <div key={d.day} className="group relative flex-1">
                <div className="rounded-t bg-coral/80 transition group-hover:bg-coral" style={{ height: `${Math.max(2, (d.views / max) * 168)}px` }} />
                <span className="pointer-events-none absolute -top-8 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-xs group-hover:block">
                  {new Date(d.day).toLocaleDateString("es", { day: "numeric", month: "short", timeZone: "UTC" })}: {d.views}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <h2 className="mb-3 font-bold">Dramas más vistos</h2>
          {data.topDramas.length === 0 ? (
            <p className="text-sm text-mist">Sin datos.</p>
          ) : (
            <table className="table">
              <thead><tr><th>Drama</th><th className="text-right">Vistas</th><th className="text-right">Completas</th></tr></thead>
              <tbody>
                {data.topDramas.map((t) => (
                  <tr key={t.drama_id}>
                    <td><Link href={`/dramas/${t.drama_id}`} className="font-semibold hover:text-coral">{t.title}</Link></td>
                    <td className="text-right tabular-nums">{nf.format(t.views)}</td>
                    <td className="text-right tabular-nums">{nf.format(t.completions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="card">
          <h2 className="mb-3 font-bold">Capítulos con errores de fuente</h2>
          {data.sourceErrors.length === 0 ? (
            <p className="text-sm text-mist">Ningún error de reproducción registrado.</p>
          ) : (
            <table className="table">
              <thead><tr><th>Capítulo</th><th className="text-right">Errores</th></tr></thead>
              <tbody>
                {data.sourceErrors.map((s) => (
                  <tr key={s.episode_id}>
                    <td><Link href={`/capitulos/${s.episode_id}`} className="font-mono text-xs hover:text-coral">{s.episode_id}</Link></td>
                    <td className="text-right tabular-nums">{s.errors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
