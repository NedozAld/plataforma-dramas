"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, errMsg } from "@/lib/api";

// ───────── Sesión del administrador ─────────

export type AdminMe = { id: string; email: string; displayName: string; roles: string[]; permissions: string[] };
export const AdminContext = createContext<AdminMe | null>(null);
export const useAdmin = () => useContext(AdminContext)!;
export const useCan = () => {
  const me = useContext(AdminContext);
  return (perm: string) => !!me?.permissions.includes(perm);
};

// ───────── Carga de datos ─────────

/** GET a la API con estado de carga, error y recarga. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError("");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}

// ───────── Avisos ─────────

type Toast = { id: number; text: string; kind: "ok" | "error" };
const ToastContext = createContext<(text: string, kind?: Toast["kind"]) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 7000 : 3500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`whitespace-pre-line rounded-xl px-4 py-3 text-sm font-semibold shadow-xl ${t.kind === "ok" ? "bg-emerald-500 text-ink" : "bg-red-500 text-white"}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** Ejecuta una acción con aviso de éxito o error. Devuelve true si salió bien. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn: () => Promise<unknown>, ok?: string) => {
      setBusy(true);
      try {
        await fn();
        if (ok) toast(ok);
        return true;
      } catch (e) {
        toast(errMsg(e), "error");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { run, busy };
}

// ───────── Piezas visuales ─────────

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-extrabold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-mist">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const STATUS: Record<string, [string, string]> = {
  draft: ["Borrador", "bg-white/10 text-mist"],
  published: ["Publicado", "bg-emerald-500/15 text-emerald-300"],
  archived: ["Archivado", "bg-white/5 text-mist/70"],
  active: ["Activo", "bg-emerald-500/15 text-emerald-300"],
  suspended: ["Suspendido", "bg-red-500/15 text-red-300"],
  ready: ["Listo", "bg-emerald-500/15 text-emerald-300"],
  processing: ["Procesando", "bg-amber/15 text-amber"],
  uploaded: ["En cola", "bg-amber/15 text-amber"],
  pending_upload: ["Subiendo", "bg-amber/15 text-amber"],
  failed: ["Error", "bg-red-500/15 text-red-300"],
  approved: ["Aprobado", "bg-emerald-500/15 text-emerald-300"],
  pending_approval: ["Pendiente", "bg-amber/15 text-amber"],
  disabled: ["Desactivado", "bg-white/5 text-mist/70"],
};

export function Badge({ status }: { status: string }) {
  const [label, cls] = STATUS[status] ?? [status, "bg-white/10 text-mist"];
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${cls}`}>{label}</span>;
}

export function Loading() {
  return (
    <div className="flex justify-center py-16">
      <span className="h-8 w-8 animate-spin rounded-full border-4 border-white/15 border-t-coral" />
    </div>
  );
}

export function ErrorBox({ error }: { error: string }) {
  return error ? <p className="whitespace-pre-line rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p> : null;
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-mist/80">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-3 text-sm font-semibold">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 rounded-full transition disabled:opacity-50 ${checked ? "bg-coral" : "bg-white/15"}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${checked ? "left-[22px]" : "left-0.5"}`} />
      </button>
      {label}
    </label>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-16" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-lg rounded-2xl border border-line bg-night p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-extrabold">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-mist hover:bg-white/10" aria-label="Cerrar">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-end gap-3 text-sm">
      <button className="btn-ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>Anterior</button>
      <span className="text-mist">Página {page} de {pages}</span>
      <button className="btn-ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>Siguiente</button>
    </div>
  );
}

export type Paginated<T> = { items: T[]; page: number; pageSize: number; total: number };
