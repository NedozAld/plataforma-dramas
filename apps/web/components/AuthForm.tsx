"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, ClientApiError } from "@/lib/client";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const params = useSearchParams();
  const back = params.get("volver");
  const target = back && back.startsWith("/") && !back.startsWith("//") ? back : "/";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(form: FormData) {
    setBusy(true);
    setError("");
    try {
      if (mode === "login") {
        await api("/v1/auth/login", { body: { email: form.get("email"), password: form.get("password") } });
      } else {
        await api("/v1/auth/register", { body: { email: form.get("email"), password: form.get("password"), displayName: form.get("displayName") } });
      }
      router.push(target);
      router.refresh();
    } catch (e) {
      setError(e instanceof ClientApiError ? e.message : "No se pudo completar. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full rounded-xl border border-line bg-night px-4 py-3 focus:border-coral focus:outline-none";
  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="text-2xl font-extrabold">{mode === "login" ? "Entrar" : "Crear cuenta"}</h1>
      <p className="mt-1 text-sm text-mist">
        {mode === "login" ? "Guarda tu lista y sigue donde lo dejaste." : "Es gratis. Puedes ver sin cuenta, pero con ella guardas tu progreso."}
      </p>
      <form action={submit} className="mt-8 space-y-4">
        {mode === "register" && (
          <div>
            <label htmlFor="displayName" className="mb-1 block text-sm font-semibold">Nombre</label>
            <input id="displayName" name="displayName" required maxLength={60} autoComplete="nickname" className={input} />
          </div>
        )}
        <div>
          <label htmlFor="email" className="mb-1 block text-sm font-semibold">Correo</label>
          <input id="email" name="email" type="email" required autoComplete="email" className={input} />
        </div>
        <div>
          <label htmlFor="password" className="mb-1 block text-sm font-semibold">Contraseña</label>
          <input id="password" name="password" type="password" required minLength={mode === "register" ? 12 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"} className={input} />
          {mode === "register" && <p className="mt-1 text-xs text-mist">Mínimo 12 caracteres.</p>}
        </div>
        {error && <p role="alert" className="rounded-lg bg-coral/15 px-3 py-2 text-sm text-coral">{error}</p>}
        <button disabled={busy} className="w-full rounded-full bg-coral py-3 font-bold text-ink hover:bg-coral-dark disabled:opacity-60">
          {busy ? "Un momento…" : mode === "login" ? "Entrar" : "Crear cuenta"}
        </button>
      </form>
      <p className="mt-6 text-center text-sm text-mist">
        {mode === "login" ? (
          <>¿No tienes cuenta? <Link href={`/registro${back ? `?volver=${encodeURIComponent(back)}` : ""}`} className="font-bold text-white hover:text-coral">Regístrate</Link></>
        ) : (
          <>¿Ya tienes cuenta? <Link href={`/entrar${back ? `?volver=${encodeURIComponent(back)}` : ""}`} className="font-bold text-white hover:text-coral">Entra</Link></>
        )}
      </p>
    </div>
  );
}
