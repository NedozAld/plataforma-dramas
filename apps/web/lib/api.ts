// Acceso a la API desde Server Components (servidor a servidor).
import { cookies } from "next/headers";

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:4000";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** GET a la API. Con `withSession` reenvía las cookies del visitante (datos personales). */
export async function apiGet<T>(path: string, { withSession = false } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (withSession) {
    const jar = await cookies();
    headers.cookie = jar.getAll().map((c) => `${c.name}=${c.value}`).join("; ");
  }
  const res = await fetch(`${API}${path}`, { headers, cache: "no-store" });
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${path}`);
  return (await res.json()) as T;
}

/** Igual que apiGet, pero devuelve null en 404. */
export async function apiGetOrNull<T>(path: string, opts?: { withSession?: boolean }): Promise<T | null> {
  try {
    return await apiGet<T>(path, opts);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}
