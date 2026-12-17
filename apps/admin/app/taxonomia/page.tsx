"use client";
import { useState } from "react";
import { api, slugify } from "@/lib/api";
import { Field, Loading, Modal, PageHeader, useAction, useApi } from "@/components/ui";

type Taxon = { id: number; slug: string; name: string; description: string | null; sortOrder: number; isActive: boolean };

function TaxonomyTable({ kind, title }: { kind: "genres" | "categories"; title: string }) {
  const { data, loading, reload } = useApi<Taxon[]>(`/v1/admin/${kind}`);
  const [editing, setEditing] = useState<Taxon | "new" | null>(null);
  const { run, busy } = useAction();
  const item = editing === "new" ? null : editing;
  return (
    <section className="card space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-bold">{title}</h2>
        <button className="btn-ghost" onClick={() => setEditing("new")}>Añadir</button>
      </div>
      {loading && !data ? <Loading /> : (
        <table className="table">
          <thead><tr><th>Nombre</th><th>Slug</th><th>Orden</th><th>Activo</th><th /></tr></thead>
          <tbody>
            {data?.map((t) => (
              <tr key={t.id}>
                <td className="font-semibold">{t.name}</td>
                <td className="font-mono text-xs text-mist">{t.slug}</td>
                <td className="tabular-nums">{t.sortOrder}</td>
                <td>{t.isActive ? "Sí" : "No"}</td>
                <td className="text-right"><button className="btn-ghost" onClick={() => setEditing(t)}>Editar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && (
        <Modal title={item ? `Editar ${item.name}` : `Nuevo (${title.toLowerCase()})`} onClose={() => setEditing(null)}>
          <form className="space-y-4" action={async (f) => {
            const name = String(f.get("name")).trim();
            const body = { name, slug: String(f.get("slug") || slugify(name)), description: String(f.get("description") || "") || null, sortOrder: Number(f.get("sortOrder") || 0), isActive: f.get("isActive") === "on" };
            const ok = await run(() => api(item ? `/v1/admin/${kind}/${item.id}` : `/v1/admin/${kind}`, { method: item ? "PUT" : "POST", body }).then(reload), "Guardado");
            if (ok) setEditing(null);
          }}>
            <Field label="Nombre"><input name="name" required maxLength={80} defaultValue={item?.name} className="input" /></Field>
            <Field label="Slug"><input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={item?.slug} className="input font-mono" /></Field>
            <Field label="Descripción"><textarea name="description" rows={2} defaultValue={item?.description ?? ""} className="input" /></Field>
            <Field label="Orden"><input name="sortOrder" type="number" min={0} max={1000} defaultValue={item?.sortOrder ?? 0} className="input" /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={item?.isActive ?? true} className="accent-coral" /> Activo (visible en la web)</label>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancelar</button><button className="btn-primary" disabled={busy}>Guardar</button></div>
          </form>
        </Modal>
      )}
    </section>
  );
}

export default function TaxonomyPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Géneros y categorías" subtitle="Los géneros forman las filas de la portada y los filtros del catálogo." />
      <div className="grid gap-6 lg:grid-cols-2">
        <TaxonomyTable kind="genres" title="Géneros" />
        <TaxonomyTable kind="categories" title="Categorías" />
      </div>
    </div>
  );
}
