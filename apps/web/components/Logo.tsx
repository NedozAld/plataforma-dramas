/** Logotipo de Tramia: una «T» cuyo trazo es una línea de pulso que termina en un triángulo de reproducción. */
export function Logo({ className = "h-8" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg viewBox="0 0 40 40" className="h-full w-auto" aria-hidden="true">
        <rect width="40" height="40" rx="11" fill="#FF5A5F" />
        <path d="M9 12h22" stroke="#14101A" strokeWidth="4" strokeLinecap="round" />
        <path d="M20 12v6l-3 4 6 4-3 3v3" stroke="#14101A" strokeWidth="3.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M26 24l6 3.5-6 3.5z" fill="#FFB547" />
      </svg>
      <span className="text-xl font-extrabold tracking-tight">Tramia</span>
    </span>
  );
}
