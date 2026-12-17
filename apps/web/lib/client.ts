"use client";
// Acceso a la API desde el navegador, por el proxy /api del mismo origen.

export class ClientApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; keepalive?: boolean } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    credentials: "same-origin",
    keepalive: init.keepalive,
    headers: {
      "x-tramia-client": "web",
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ClientApiError(res.status, data?.message ?? `Error ${res.status}`, data?.details);
  return data as T;
}

export { formatDuration } from "./format";
