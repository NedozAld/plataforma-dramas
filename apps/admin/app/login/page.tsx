"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api, errMsg } from "@/lib/api";

function LoginForm() {
  const back = useSearchParams().get("volver");
  const target = back && back.startsWith("/") && !back.startsWith("//") && back !== "/login" ? back : "/";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(form: FormData) {
    setBusy(true);
    setError("");
    try {
      await api("/v1/admin/auth/login", { body: { email: form.get("email"), password: form.get("password") } });
      // Recarga completa para que el panel lea la sesión nueva.
      window.location.href = target;
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <form action={submit} className="card w-full max-w-sm space-y-4">
        <div className="mb-2 flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-coral font-black text-ink">T</span>
          <span className="text-lg font-extrabold">Tramia <span className="text-mist">Admin</span></span>
        </div>
        <label className="block">
          <span className="label">Correo</span>
          <input name="email" type="email" required autoComplete="username" className="input" />
        </label>
        <label className="block">
          <span className="label">Contraseña</span>
          <input name="password" type="password" required autoComplete="current-password" className="input" />
        </label>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        <button disabled={busy} className="btn-primary w-full py-2.5">{busy ? "Entrando…" : "Entrar"}</button>
        <p className="text-xs text-mist">La sesión caduca tras 30 minutos sin actividad.</p>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
