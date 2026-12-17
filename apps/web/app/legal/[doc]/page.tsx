import { notFound } from "next/navigation";
import type { Metadata } from "next";

// BORRADORES. Deben revisarse con asesoría legal y completarse con los datos reales del
// responsable (nombre o empresa, domicilio, contacto) antes de abrir la plataforma al público.
const DOCS: Record<string, { title: string; sections: [string, string][] }> = {
  terminos: {
    title: "Términos de uso",
    sections: [
      ["Servicio", "Tramia ofrece acceso gratuito a series y microdramas en streaming, financiado con publicidad. Registrarse es opcional."],
      ["Cuenta", "Si creas una cuenta, eres responsable de mantener tu contraseña en secreto. Podemos suspender cuentas que incumplan estos términos."],
      ["Contenido y derechos", "Todo el contenido se publica con autorización de sus titulares de derechos. Si crees que algún contenido infringe tus derechos, escríbenos y lo revisaremos."],
      ["Uso permitido", "El contenido es para uso personal y no comercial. No está permitido descargarlo, redistribuirlo ni eludir las medidas técnicas del servicio."],
      ["Publicidad", "El servicio muestra anuncios entre capítulos y en algunas páginas. No está permitido generar clics o visualizaciones artificiales."],
    ],
  },
  privacidad: {
    title: "Política de privacidad",
    sections: [
      ["Qué datos tratamos", "Si te registras: correo, nombre visible y contraseña cifrada. Para todos los visitantes: un identificador anónimo del navegador, el historial de reproducción y datos técnicos (IP, navegador) con fines de seguridad y estadística."],
      ["Para qué", "Prestar el servicio, recordar tu progreso y tu lista, prevenir abusos, elaborar estadísticas agregadas y mostrar publicidad."],
      ["Publicidad", "Los proveedores publicitarios pueden usar cookies o identificadores para mostrar y medir anuncios. Donde la ley lo exige, solo lo hacen con tu consentimiento, que puedes retirar en cualquier momento."],
      ["Conservación", "Los eventos de reproducción se conservan un máximo de 13 meses. Puedes borrar tu historial desde tu cuenta y solicitar la eliminación de tus datos."],
      ["Tus derechos", "Puedes acceder, rectificar, suprimir u oponerte al tratamiento de tus datos escribiendo al contacto indicado por el responsable."],
    ],
  },
  cookies: {
    title: "Política de cookies",
    sections: [
      ["Cookies necesarias", "tramia_session (sesión iniciada), tramia_vk (identificador anónimo para estadísticas y frecuencia de anuncios) y cookies de seguridad. Son imprescindibles para el servicio."],
      ["Cookies de terceros", "Los proveedores de publicidad pueden instalar cookies propias cuando se muestran anuncios. Se gestionan mediante el aviso de consentimiento."],
      ["Cómo gestionarlas", "Puedes cambiar tus preferencias desde el aviso de consentimiento o borrar las cookies desde tu navegador."],
    ],
  },
};

type Props = { params: Promise<{ doc: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const doc = DOCS[(await params).doc];
  return doc ? { title: doc.title } : {};
}

export default async function LegalPage({ params }: Props) {
  const doc = DOCS[(await params).doc];
  if (!doc) notFound();
  return (
    <article className="mx-auto max-w-3xl space-y-6 px-4 py-12">
      <h1 className="text-3xl font-extrabold">{doc.title}</h1>
      <p className="rounded-xl border border-amber/40 bg-amber/10 px-4 py-3 text-sm text-amber">
        Borrador pendiente de revisión legal. Antes de abrir el servicio al público hay que completarlo con los datos del responsable.
      </p>
      {doc.sections.map(([h, p]) => (
        <section key={h} className="space-y-2">
          <h2 className="text-lg font-bold">{h}</h2>
          <p className="text-mist">{p}</p>
        </section>
      ))}
    </article>
  );
}
