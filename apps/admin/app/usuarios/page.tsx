"use client";
import { useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { Badge, ErrorBox, Loading, Modal, PageHeader, Pager, type Paginated, useAction, useAdmin, useApi, useCan } from "@/components/ui";

type User = { id: string; email: string; displayName: string; status: string; createdAt: string; lastLoginAt: string | null; roles: string[] };
type Roles = { roles: { key: string; name: string; description: string | null }[] };

export default function UsersPage() {
  const me = useAdmin();
  const can = useCan();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<Paginated<User>>(`/v1/admin/users?page=${page}&pageSize=24${q ? `&q=${encodeURIComponent(q)}` : ""}`);
  const { data: roles } = useApi<Roles>(can("role.manage") || can("user.manage") ? "/v1/admin/roles" : null);
  const [editing, setEditing] = useState<User | null>(null);
  const { run, busy } = useAction();

  return (
    <div>
      <PageHeader title="Usuarios" subtitle="Cuentas registradas y roles del equipo. Los espectadores sin rol solo usan la web." />
      <input className="input mb-4 max-w-xs" placeholder="Buscar por correo o nombre…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Buscar" />
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && (
        <div className="card overflow-x-auto p-0">
          <table className="table">
            <thead><tr><th>Usuario</th><th>Roles</th><th>Estado</th><th>Alta</th><th>Último acceso</th><th /></tr></thead>
            <tbody>
              {data.items.map((u) => (
                <tr key={u.id}>
                  <td><p className="font-semibold">{u.displayName}{u.id === me.id && <span className="ml-1 text-xs text-mist">(tú)</span>}</p><p className="text-xs text-mist">{u.email}</p></td>
                  <td className="text-xs">{u.roles.length ? u.roles.join(", ") : <span className="text-mist">Espectador</span>}</td>
                  <td><Badge status={u.status} /></td>
                  <td className="text-xs text-mist">{fmtDate(u.createdAt)}</td>
                  <td className="text-xs text-mist">{fmtDate(u.lastLoginAt)}</td>
                  <td className="text-right">{can("user.manage") && <button className="btn-ghost" onClick={() => setEditing(u)}>Editar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      {editing && (
        <Modal title={editing.email} onClose={() => setEditing(null)}>
          <form className="space-y-4" action={async (f) => {
            const body: Record<string, unknown> = { status: f.get("status"), displayName: String(f.get("displayName")).trim() };
            if (can("role.manage")) body.roles = f.getAll("roles").map(String);
            const ok = await run(() => api(`/v1/admin/users/${editing.id}`, { method: "PATCH", body }).then(reload), "Usuario actualizado");
            if (ok) setEditing(null);
          }}>
            <label className="block"><span className="label">Nombre visible</span><input name="displayName" defaultValue={editing.displayName} required maxLength={60} className="input" /></label>
            <label className="block">
              <span className="label">Estado</span>
              <select name="status" defaultValue={editing.status} className="input" disabled={editing.id === me.id}>
                <option value="active">Activo</option>
                <option value="suspended">Suspendido (cierra todas sus sesiones)</option>
              </select>
              {editing.id === me.id && <input type="hidden" name="status" value={editing.status} />}
            </label>
            {can("role.manage") && roles && (
              <fieldset>
                <legend className="label">Roles del panel</legend>
                <div className="space-y-2">
                  {roles.roles.map((r) => (
                    <label key={r.key} className="flex items-start gap-2 text-sm">
                      <input type="checkbox" name="roles" value={r.key} defaultChecked={editing.roles.includes(r.key)} className="mt-1 accent-coral" />
                      <span><span className="font-semibold">{r.name}</span>{r.description && <span className="block text-xs text-mist">{r.description}</span>}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancelar</button><button className="btn-primary" disabled={busy}>Guardar</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
