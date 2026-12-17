"use client";
// Cliente de la API de administración. Va por el proxy /api del mismo origen: la cookie
// tramia_admin (SameSite=Strict) nunca sale del panel.

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

type Init = { method?: string; body?: unknown; form?: FormData };

export async function api<T = unknown>(path: string, init: Init = {}): Promise<T> {
  const headers: Record<string, string> = { "x-tramia-client": "admin" };
  let body: BodyInit | undefined;
  if (init.form) body = init.form;
  else if (init.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.body);
  }
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (body === undefined ? "GET" : "POST"),
    credentials: "same-origin",
    headers,
    body,
  });
  if (res.status === 401 && !path.startsWith("/v1/admin/auth/")) {
    window.location.href = `/login?volver=${encodeURIComponent(location.pathname)}`;
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const details = typeof data?.details === "string" ? `\n${data.details}` : "";
    throw new ApiError(res.status, (data?.message ?? `Error ${res.status}`) + details, data?.details);
  }
  return data as T;
}

// Las subidas van DIRECTAS a la API: el proxy de Next guarda el cuerpo en memoria y lo corta a
// 10 MB. La cookie de admin viaja porque panel y API comparten sitio (mismo host en desarrollo,
// mismo dominio con COOKIE_DOMAIN en producción) y la API acepta el origen del panel por CORS.
const UPLOAD_BASE = process.env.NEXT_PUBLIC_API_PUBLIC_URL ?? "http://localhost:4000";

/** Subida de archivos con progreso (XHR: fetch no informa del progreso de subida). */
export function upload<T>(file: File, onProgress?: (pct: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${UPLOAD_BASE}/v1/admin/media/upload`);
    xhr.withCredentials = true;
    xhr.setRequestHeader("x-tramia-client", "admin");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      const data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(xhr.status, data?.message ?? `Error ${xhr.status}`));
    };
    xhr.onerror = () => reject(new ApiError(0, "Error de red al subir el archivo"));
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" }) : "—";

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Error inesperado");

export const slugify = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);
