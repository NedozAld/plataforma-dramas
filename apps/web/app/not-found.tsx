import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center">
      <p className="text-6xl font-extrabold text-coral">404</p>
      <h1 className="mt-4 text-2xl font-extrabold">Esta historia no está aquí</h1>
      <p className="mt-2 text-mist">Puede que el enlace esté mal o que el contenido ya no esté disponible.</p>
      <Link href="/catalogo" className="mt-6 inline-block rounded-full bg-coral px-6 py-3 font-bold text-ink">Ir al catálogo</Link>
    </div>
  );
}
