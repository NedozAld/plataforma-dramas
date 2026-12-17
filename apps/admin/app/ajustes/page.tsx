"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { ErrorBox, Field, Loading, PageHeader, Toggle, useAction, useApi } from "@/components/ui";

type Setting = { key: string; value: unknown; description: string | null };

const LABELS: Record<string, { label: string; hint?: string; type: "text" | "number" | "bool" | "list" }> = {
  "site.name": { label: "Nombre del sitio", type: "text" },
  "playback.qualify_seconds": { label: "Segundos para una vista válida", type: "number", hint: "Entre 5 y 300." },
  "playback.qualify_ratio": { label: "Fracción para capítulos cortos", type: "number", hint: "Para capítulos de menos de 60 s. Entre 0.1 y 1." },
  "video.external_hosts": { label: "Hosts de vídeo externos autorizados", type: "list", hint: "Uno por línea, p. ej. cdn.miestudio.com. Solo se aceptan fuentes externas de estos hosts." },
  "analytics.timezone": { label: "Zona horaria de las estadísticas", type: "text", hint: "Formato IANA, p. ej. America/Mexico_City." },
  "maintenance.enabled": { label: "Modo mantenimiento", type: "bool" },
};

function SettingRow({ s, onSaved }: { s: Setting; onSaved: () => void }) {
  const meta = LABELS[s.key] ?? { label: s.key, type: "text" as const };
  const initial = meta.type === "list" ? (s.value as string[]).join("\n") : meta.type === "bool" ? Boolean(s.value) : String(s.value ?? "");
  const [value, setValue] = useState<string | boolean>(initial);
  const { run, busy } = useAction();
  const parse = () => (meta.type === "number" ? Number(value) : meta.type === "list" ? String(value).split(/\s+/).map((x) => x.trim()).filter(Boolean) : value);
  return (
    <div className="flex flex-wrap items-end gap-3 border-b border-line/50 py-4 last:border-0">
      <div className="min-w-64 flex-1">
        {meta.type === "bool" ? (
          <Toggle checked={value as boolean} onChange={setValue} label={meta.label} />
        ) : (
          <Field label={meta.label} hint={meta.hint ?? s.description ?? undefined}>
            {meta.type === "list" ? (
              <textarea rows={3} value={value as string} onChange={(e) => setValue(e.target.value)} className="input font-mono" />
            ) : (
              <input type={meta.type === "number" ? "number" : "text"} step="any" value={value as string} onChange={(e) => setValue(e.target.value)} className="input" />
            )}
          </Field>
        )}
      </div>
      <button className="btn-ghost" disabled={busy} onClick={() => run(() => api(`/v1/admin/settings/${encodeURIComponent(s.key)}`, { method: "PUT", body: { value: parse() } }).then(onSaved), "Ajuste guardado")}>Guardar</button>
    </div>
  );
}

export default function SettingsPage() {
  const { data, error, loading, reload } = useApi<Setting[]>("/v1/admin/settings");
  return (
    <div>
      <PageHeader title="Ajustes" subtitle="Configuración general. Las claves y secretos nunca se guardan aquí: van en variables de entorno del servidor." />
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : <div className="card py-1">{data?.map((s) => <SettingRow key={s.key} s={s} onSaved={reload} />)}</div>}
    </div>
  );
}
