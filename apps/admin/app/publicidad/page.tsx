"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { Badge, ErrorBox, Field, Loading, Modal, PageHeader, Toggle, useAction, useApi, useCan } from "@/components/ui";

type Settings = {
  adsEnabled: boolean; episodesPerBreak: number; countRule: "qualified" | "started"; sessionIdleMinutes: number; returnBehavior: "new_cycle" | "keep_cycle";
  persistentTtlHours: number; onFailure: "retry_next_transition" | "reset"; maxAttemptsPerCycle: number; minSecondsBetweenBreaks: number;
  breakTimeoutSeconds: number; noFillBehavior: "continue" | "fallback_then_continue";
};
type Provider = { id: number; key: string; name: string; status: string; publicConfig: Record<string, string | number | boolean>; credentialsRef: string | null; notes: string | null; units: number };
type Unit = { id: string; providerId: number; key: string; name: string; format: string; platform: string; unitRef: string; isActive: boolean; provider: { name: string; status: string } };
type Placement = { id: number; key: string; name: string; kind: string; allowedFormats: string[]; isActive: boolean; description: string | null; units: { adUnitId: string; priority: number; isActive: boolean; name: string; format: string; provider: string; providerStatus: string }[] };
type Overview = { settings: Settings; providers: Provider[]; placements: Placement[]; units: Unit[] };
type Stats = { internal: Record<string, number | string>[]; official: Record<string, number | string>[]; breaks: { status: string; n: number }[] };

const FORMAT: Record<string, string> = { vast_preroll: "Vídeo VAST", display: "Display", native: "Nativo", interstitial: "Intersticial" };

export default function AdsPage() {
  const can = useCan();
  const manage = can("ads.manage");
  const { data, error, loading, reload } = useApi<Overview>("/v1/admin/ads/overview");
  const { data: stats } = useApi<Stats>("/v1/admin/ads/stats?days=30");
  const [provider, setProvider] = useState<Provider | "new" | null>(null);
  const [unit, setUnit] = useState<Unit | "new" | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;

  const totals = (stats?.internal ?? []).reduce<Record<string, number>>((t, r) => {
    for (const k of ["breaks_issued", "breaks_completed", "requests", "fills", "impressions", "clicks", "errors", "no_fills"]) t[k] = (t[k] ?? 0) + Number(r[k] ?? 0);
    return t;
  }, {});

  return (
    <div className="space-y-6">
      <PageHeader
        title="Publicidad"
        subtitle="Un anuncio entre capítulos cada N capítulos, nunca en mitad de uno. Solo se sirven anuncios reales de proveedores aprobados: si no hay anuncio, el capítulo empieza sin espera."
      />

      <SettingsCard settings={data.settings} editable={manage} hasApproved={data.providers.some((p) => p.status === "approved") && data.units.some((u) => u.isActive)} onSaved={reload} />

      <section className="card">
        <h2 className="mb-1 font-bold">Últimos 30 días (medición interna)</h2>
        <p className="mb-4 text-xs text-mist">Cifras orientativas. Los ingresos reales son los del informe de cada proveedor.</p>
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {[["Pausas emitidas", totals.breaks_issued], ["Pausas completadas", totals.breaks_completed], ["Impresiones", totals.impressions], ["Sin anuncio", totals.no_fills]].map(([l, v]) => (
            <div key={l as string} className="rounded-xl bg-white/5 p-3"><p className="text-xs text-mist">{l}</p><p className="text-xl font-extrabold tabular-nums">{Number(v ?? 0)}</p></div>
          ))}
        </div>
      </section>

      <section className="card space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Proveedores</h2>
          {manage && <button className="btn-ghost" onClick={() => setProvider("new")}>Añadir proveedor</button>}
        </div>
        {data.providers.length === 0 ? (
          <p className="text-sm text-mist">Aún no hay proveedores. Da de alta tu cuenta (por ejemplo Google Ad Manager o AdSense para vídeo) cuando el proveedor la haya aprobado.</p>
        ) : (
          <table className="table">
            <thead><tr><th>Proveedor</th><th>Estado</th><th>Unidades</th><th>Credenciales</th><th /></tr></thead>
            <tbody>
              {data.providers.map((p) => (
                <tr key={p.id}>
                  <td><p className="font-semibold">{p.name}</p><p className="font-mono text-xs text-mist">{p.key}</p></td>
                  <td><Badge status={p.status} /></td>
                  <td className="tabular-nums">{p.units}</td>
                  <td className="font-mono text-xs text-mist">{p.credentialsRef ? `env: ${p.credentialsRef}` : "—"}</td>
                  <td className="text-right">{manage && <button className="btn-ghost" onClick={() => setProvider(p)}>Editar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Unidades de anuncio</h2>
          {manage && data.providers.length > 0 && <button className="btn-ghost" onClick={() => setUnit("new")}>Añadir unidad</button>}
        </div>
        {data.units.length === 0 ? (
          <p className="text-sm text-mist">Sin unidades.</p>
        ) : (
          <table className="table">
            <thead><tr><th>Unidad</th><th>Formato</th><th>Plataforma</th><th>Proveedor</th><th>Activa</th><th /></tr></thead>
            <tbody>
              {data.units.map((u) => (
                <tr key={u.id}>
                  <td><p className="font-semibold">{u.name}</p><p className="max-w-xs truncate font-mono text-xs text-mist">{u.unitRef}</p></td>
                  <td>{FORMAT[u.format] ?? u.format}</td>
                  <td>{u.platform}</td>
                  <td>{u.provider.name} <Badge status={u.provider.status} /></td>
                  <td>{u.isActive ? "Sí" : "No"}</td>
                  <td className="text-right">{manage && <button className="btn-ghost" onClick={() => setUnit(u)}>Editar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card space-y-3">
        <h2 className="font-bold">Ubicaciones</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {data.placements.map((p) => (
            <div key={p.id} className="rounded-xl border border-line/60 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{p.name}</p>
                  <p className="text-xs text-mist">{p.description}</p>
                </div>
                <span className={`text-xs font-bold ${p.isActive ? "text-emerald-300" : "text-mist"}`}>{p.isActive ? "Activa" : "Inactiva"}</span>
              </div>
              <p className="mt-2 text-xs text-mist">Formatos: {p.allowedFormats.map((f) => FORMAT[f] ?? f).join(", ")}</p>
              <ul className="mt-2 space-y-1 text-sm">
                {p.units.map((u) => <li key={u.adUnitId}>#{u.priority} {u.name} <span className="text-xs text-mist">({u.provider})</span></li>)}
              </ul>
              {manage && <button className="btn-ghost mt-3" onClick={() => setPlacement(p)}>Configurar</button>}
            </div>
          ))}
        </div>
      </section>

      {provider && <ProviderModal provider={provider === "new" ? null : provider} onClose={() => setProvider(null)} onSaved={reload} />}
      {unit && <UnitModal unit={unit === "new" ? null : unit} providers={data.providers} onClose={() => setUnit(null)} onSaved={reload} />}
      {placement && <PlacementModal placement={placement} units={data.units} onClose={() => setPlacement(null)} onSaved={reload} />}
    </div>
  );
}

function SettingsCard({ settings, editable, hasApproved, onSaved }: { settings: Settings; editable: boolean; hasApproved: boolean; onSaved: () => void }) {
  const [s, setS] = useState(settings);
  const { run, busy } = useAction();
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => ({ ...x, [k]: v }));
  const num = (k: keyof Settings, label: string, min: number, max: number, hint?: string) => (
    <Field label={label} hint={hint}>
      <input type="number" min={min} max={max} value={s[k] as number} onChange={(e) => set(k, Number(e.target.value) as never)} className="input" />
    </Field>
  );
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">Pausas entre capítulos</h2>
        <Toggle checked={s.adsEnabled} onChange={(v) => set("adsEnabled", v)} label={s.adsEnabled ? "Publicidad activada" : "Publicidad desactivada"} disabled={!editable} />
      </div>
      {!hasApproved && (
        <p className="rounded-xl border border-amber/30 bg-amber/10 px-4 py-3 text-sm text-amber">
          Para activar la publicidad hace falta un proveedor aprobado con al menos una unidad activa. Mientras tanto no se muestra nada: ni anuncios ni huecos.
        </p>
      )}
      <fieldset disabled={!editable} className="grid gap-4 sm:grid-cols-3">
        {num("episodesPerBreak", "Capítulos por pausa", 1, 20, "N: una pausa antes de cada N capítulos iniciados.")}
        <Field label="Qué capítulo cuenta">
          <select value={s.countRule} onChange={(e) => set("countRule", e.target.value as Settings["countRule"])} className="input">
            <option value="qualified">Visto de verdad (≥30 s)</option>
            <option value="started">Solo con empezarlo</option>
          </select>
        </Field>
        {num("sessionIdleMinutes", "Sesión caduca tras (min)", 5, 240, "Sin actividad, el contador vuelve a empezar.")}
        <Field label="Al volver otro día">
          <select value={s.returnBehavior} onChange={(e) => set("returnBehavior", e.target.value as Settings["returnBehavior"])} className="input">
            <option value="new_cycle">Empieza un ciclo nuevo</option>
            <option value="keep_cycle">Conserva el contador</option>
          </select>
        </Field>
        {num("persistentTtlHours", "Conservar contador (h)", 1, 168)}
        <Field label="Si el anuncio falla">
          <select value={s.onFailure} onChange={(e) => set("onFailure", e.target.value as Settings["onFailure"])} className="input">
            <option value="retry_next_transition">Reintentar en el siguiente cambio</option>
            <option value="reset">Reiniciar el contador</option>
          </select>
        </Field>
        {num("maxAttemptsPerCycle", "Intentos por ciclo", 1, 5)}
        {num("minSecondsBetweenBreaks", "Mínimo entre pausas (s)", 0, 3600)}
        {num("breakTimeoutSeconds", "Espera máxima del anuncio (s)", 3, 30, "Pasado este tiempo sin anuncio, se continúa.")}
      </fieldset>
      {editable && (
        <div className="flex justify-end">
          <button className="btn-primary" disabled={busy} onClick={() => run(() => api("/v1/admin/ads/settings", { method: "PUT", body: s }).then(onSaved), "Ajustes de publicidad guardados")}>Guardar</button>
        </div>
      )}
    </section>
  );
}

function ProviderModal({ provider, onClose, onSaved }: { provider: Provider | null; onClose: () => void; onSaved: () => void }) {
  const { run, busy } = useAction();
  return (
    <Modal title={provider ? `Editar ${provider.name}` : "Nuevo proveedor"} onClose={onClose}>
      <form
        className="space-y-4"
        action={async (f) => {
          let publicConfig: Record<string, unknown> = {};
          const raw = String(f.get("publicConfig") || "").trim();
          if (raw) {
            try { publicConfig = JSON.parse(raw); } catch { alert("La configuración pública debe ser JSON válido"); return; }
          }
          const body = { key: f.get("key"), name: f.get("name"), status: f.get("status"), publicConfig, credentialsRef: String(f.get("credentialsRef") || "") || null, notes: String(f.get("notes") || "") || null };
          const ok = await run(() => api(provider ? `/v1/admin/ads/providers/${provider.id}` : "/v1/admin/ads/providers", { method: provider ? "PUT" : "POST", body }), "Proveedor guardado");
          if (ok) { onSaved(); onClose(); }
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Clave"><input name="key" required pattern="[a-z][a-z0-9_]*" defaultValue={provider?.key} className="input font-mono" placeholder="google_ima" /></Field>
          <Field label="Nombre"><input name="name" required defaultValue={provider?.name} className="input" /></Field>
        </div>
        <Field label="Estado" hint="Solo los proveedores aprobados sirven anuncios.">
          <select name="status" defaultValue={provider?.status ?? "draft"} className="input">
            <option value="draft">Borrador</option>
            <option value="pending_approval">Pendiente de aprobación</option>
            <option value="approved">Aprobado</option>
            <option value="suspended">Suspendido</option>
            <option value="disabled">Desactivado</option>
          </select>
        </Field>
        <Field label="Configuración pública (JSON)" hint='Solo datos públicos, p. ej. {"publisherId":"pub-123"}. Nunca claves ni tokens.'>
          <textarea name="publicConfig" rows={3} defaultValue={provider ? JSON.stringify(provider.publicConfig, null, 2) : "{}"} className="input font-mono text-xs" />
        </Field>
        <Field label="Variable de entorno de credenciales" hint="Nombre de la variable en el servidor (p. ej. ADS_GAM_KEY). La clave nunca se guarda en la base de datos.">
          <input name="credentialsRef" pattern="[A-Z][A-Z0-9_]*" defaultValue={provider?.credentialsRef ?? ""} className="input font-mono" />
        </Field>
        <Field label="Notas"><textarea name="notes" rows={2} defaultValue={provider?.notes ?? ""} className="input" /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={busy}>Guardar</button></div>
      </form>
    </Modal>
  );
}

function UnitModal({ unit, providers, onClose, onSaved }: { unit: Unit | null; providers: Provider[]; onClose: () => void; onSaved: () => void }) {
  const { run, busy } = useAction();
  return (
    <Modal title={unit ? `Editar ${unit.name}` : "Nueva unidad"} onClose={onClose}>
      <form
        className="space-y-4"
        action={async (f) => {
          const body = { providerId: Number(f.get("providerId")), key: f.get("key"), name: f.get("name"), format: f.get("format"), platform: f.get("platform"), unitRef: f.get("unitRef"), isActive: f.get("isActive") === "on" };
          const ok = await run(() => api(unit ? `/v1/admin/ads/units/${unit.id}` : "/v1/admin/ads/units", { method: unit ? "PUT" : "POST", body }), "Unidad guardada");
          if (ok) { onSaved(); onClose(); }
        }}
      >
        <Field label="Proveedor">
          <select name="providerId" defaultValue={unit?.providerId} className="input">{providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Clave"><input name="key" required pattern="[a-z0-9_-]+" defaultValue={unit?.key} className="input font-mono" /></Field>
          <Field label="Nombre"><input name="name" required defaultValue={unit?.name} className="input" /></Field>
          <Field label="Formato">
            <select name="format" defaultValue={unit?.format ?? "vast_preroll"} className="input">{Object.entries(FORMAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </Field>
          <Field label="Plataforma">
            <select name="platform" defaultValue={unit?.platform ?? "web"} className="input"><option value="web">Web</option><option value="android">Android</option><option value="ios">iOS</option></select>
          </Field>
        </div>
        <Field label="Referencia" hint="Para vídeo: la URL HTTPS del tag VAST que te da el proveedor. Para display: el ID del bloque.">
          <textarea name="unitRef" required rows={3} defaultValue={unit?.unitRef} className="input font-mono text-xs" />
        </Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={unit?.isActive ?? true} className="accent-coral" /> Activa</label>
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={busy}>Guardar</button></div>
      </form>
    </Modal>
  );
}

function PlacementModal({ placement, units, onClose, onSaved }: { placement: Placement; units: Unit[]; onClose: () => void; onSaved: () => void }) {
  const { run, busy } = useAction();
  const compatible = units.filter((u) => placement.allowedFormats.includes(u.format));
  const [active, setActive] = useState(placement.isActive);
  const [chosen, setChosen] = useState<string[]>(placement.units.map((u) => u.adUnitId));
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  return (
    <Modal title={placement.name} onClose={onClose}>
      <div className="space-y-4">
        <Toggle checked={active} onChange={setActive} label="Ubicación activa" />
        <div>
          <p className="label">Unidades (en orden de prioridad)</p>
          {compatible.length === 0 ? (
            <p className="text-sm text-mist">No hay unidades con formato compatible ({placement.allowedFormats.map((f) => FORMAT[f] ?? f).join(", ")}).</p>
          ) : (
            <ul className="space-y-2">
              {compatible.map((u) => (
                <li key={u.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={chosen.includes(u.id)} onChange={() => toggle(u.id)} className="accent-coral" />
                    {chosen.includes(u.id) && <span className="font-bold text-coral">#{chosen.indexOf(u.id) + 1}</span>}
                    {u.name} <span className="text-xs text-mist">({u.provider.name}, {u.platform})</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={busy} onClick={async () => {
            const ok = await run(() => api(`/v1/admin/ads/placements/${placement.key}`, { method: "PUT", body: { isActive: active, units: chosen.map((adUnitId, i) => ({ adUnitId, priority: i + 1, isActive: true })) } }), "Ubicación guardada");
            if (ok) { onSaved(); onClose(); }
          }}>Guardar</button>
        </div>
      </div>
    </Modal>
  );
}
