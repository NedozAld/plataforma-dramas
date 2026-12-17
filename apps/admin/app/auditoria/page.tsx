"use client";
import { Fragment, useState } from "react";
import { fmtDate } from "@/lib/api";
import { ErrorBox, Loading, PageHeader, Pager, type Paginated, useApi } from "@/components/ui";

type Entry = {
  id: string; occurredAt: string; action: string; entityType: string; entityId: string | null; before: unknown; after: unknown; ip: string | null;
  actor: { email: string; displayName: string } | null;
};

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, loading } = useApi<Paginated<Entry>>(`/v1/admin/audit?page=${page}&pageSize=50${action ? `&action=${encodeURIComponent(action)}` : ""}`);
  return (
    <div>
      <PageHeader title="Auditoría" subtitle="Registro inalterable de todos los cambios hechos desde el panel." />
      <input className="input mb-4 max-w-xs" placeholder="Filtrar por acción (p. ej. drama.publish)" value={action} onChange={(e) => { setAction(e.target.value.trim()); setPage(1); }} aria-label="Acción" />
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && (
        <div className="card overflow-x-auto p-0">
          <table className="table">
            <thead><tr><th>Fecha</th><th>Quién</th><th>Acción</th><th>Elemento</th><th>IP</th></tr></thead>
            <tbody>
              {data.items.map((e) => (
                <Fragment key={e.id}>
                  <tr className="cursor-pointer hover:bg-white/[0.03]" onClick={() => setOpen(open === e.id ? null : e.id)}>
                    <td className="whitespace-nowrap text-xs text-mist">{fmtDate(e.occurredAt)}</td>
                    <td className="text-xs">{e.actor?.email ?? "Sistema"}</td>
                    <td className="font-mono text-xs text-lavender">{e.action}</td>
                    <td className="text-xs"><span className="text-mist">{e.entityType}</span> <span className="font-mono">{e.entityId?.slice(0, 13)}</span></td>
                    <td className="font-mono text-xs text-mist">{e.ip}</td>
                  </tr>
                  {open === e.id && (
                    <tr>
                      <td colSpan={5} className="bg-ink/60">
                        <div className="grid gap-3 md:grid-cols-2">
                          <div><p className="label">Antes</p><pre className="max-h-64 overflow-auto rounded bg-black/40 p-3 text-xs">{JSON.stringify(e.before, null, 2)}</pre></div>
                          <div><p className="label">Después</p><pre className="max-h-64 overflow-auto rounded bg-black/40 p-3 text-xs">{JSON.stringify(e.after, null, 2)}</pre></div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </div>
  );
}
