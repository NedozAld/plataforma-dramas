import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-24 text-center">
      <p className="text-5xl font-extrabold text-coral">404</p>
      <p className="mt-3 text-mist">Esta página del panel no existe.</p>
      <Link href="/" className="btn-primary mt-6">Volver al resumen</Link>
    </div>
  );
}
