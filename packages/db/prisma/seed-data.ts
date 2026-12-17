// Datos iniciales del catálogo del sistema. Los lee prisma/seed.ts.
// Cambiar aquí y volver a ejecutar `npm run db:seed`: el seed es idempotente.

import type { AdFormat, AdPlacementKind } from "../src/generated/prisma/client.ts";

export const PERMISSIONS: Record<string, string> = {
  "admin.access": "Entrar al panel administrativo",
  "analytics.view": "Ver dashboard y estadísticas",
  "drama.create": "Crear dramas",
  "drama.update": "Editar dramas, imágenes y taxonomía asignada",
  "drama.publish": "Publicar y despublicar dramas",
  "drama.archive": "Archivar dramas",
  "drama.feature": "Gestionar destacados",
  "season.manage": "Crear, editar y ordenar temporadas",
  "episode.create": "Crear capítulos",
  "episode.update": "Editar capítulos",
  "episode.publish": "Publicar y despublicar capítulos",
  "source.manage": "Gestionar las fuentes de vídeo de los capítulos",
  "media.upload": "Subir imágenes y vídeos",
  "media.manage": "Biblioteca multimedia, trabajos y proveedores de almacenamiento",
  "taxonomy.manage": "Gestionar géneros y categorías",
  "user.view": "Ver usuarios y su actividad",
  "user.manage": "Editar, activar y desactivar usuarios y asignar roles",
  "role.manage": "Crear y editar roles y sus permisos",
  "ads.view": "Ver la configuración y estadísticas de publicidad",
  "ads.manage": "Gestionar proveedores, unidades, ubicaciones y frecuencia de anuncios",
  "ads.reports.import": "Importar informes oficiales de los proveedores",
  "audit.view": "Ver el registro de auditoría",
  "settings.update": "Cambiar la configuración de la plataforma",
};

const ALL = Object.keys(PERMISSIONS);

export const ROLES: { key: string; name: string; description: string; permissions: string[] }[] = [
  {
    key: "super_admin",
    name: "Super administrador",
    description: "Acceso total. No se puede quitar el último.",
    permissions: ALL,
  },
  {
    key: "content_editor",
    name: "Editor de contenido",
    description: "Catálogo, capítulos, fuentes y multimedia.",
    permissions: [
      "admin.access", "analytics.view",
      "drama.create", "drama.update", "drama.publish", "drama.archive", "drama.feature",
      "season.manage", "episode.create", "episode.update", "episode.publish",
      "source.manage", "media.upload", "media.manage", "taxonomy.manage",
    ],
  },
  {
    key: "ads_manager",
    name: "Gestor de publicidad",
    description: "Módulo «Gestión de publicidad» completo.",
    permissions: ["admin.access", "analytics.view", "ads.view", "ads.manage", "ads.reports.import"],
  },
  {
    key: "moderator",
    name: "Moderador",
    description: "Usuarios y auditoría.",
    permissions: ["admin.access", "user.view", "user.manage", "audit.view"],
  },
  {
    key: "analyst",
    name: "Analista",
    description: "Solo lectura de estadísticas.",
    permissions: ["admin.access", "analytics.view", "ads.view"],
  },
];

export const GENRES: [slug: string, name: string][] = [
  ["romance", "Romance"],
  ["drama", "Drama"],
  ["comedia", "Comedia"],
  ["accion", "Acción"],
  ["venganza", "Venganza"],
  ["fantasia", "Fantasía"],
  ["misterio", "Misterio"],
  ["suspenso", "Suspenso"],
  ["familia", "Familia"],
  ["historico", "Histórico"],
];

export const CATEGORIES: [slug: string, name: string][] = [
  ["doblado", "Doblado"],
  ["subtitulado", "Subtitulado"],
  ["estreno", "Estreno"],
  ["en-emision", "En emisión"],
  ["completo", "Completo"],
];

// Las ubicaciones las define el código (packages/ads-client); se crean desactivadas.
export const AD_PLACEMENTS: {
  key: string;
  name: string;
  kind: AdPlacementKind;
  allowedFormats: AdFormat[];
  description: string;
}[] = [
  {
    key: "episode_transition",
    name: "Pausa entre capítulos",
    kind: "break",
    allowedFormats: ["vast_preroll", "interstitial"],
    description: "Antes de empezar un capítulo, cada N capítulos (ad_settings). Nunca interrumpe un capítulo.",
  },
  {
    key: "home_feed",
    name: "Inicio",
    kind: "slot",
    allowedFormats: ["display", "native"],
    description: "Banner entre filas de la página de inicio.",
  },
  {
    key: "catalog_grid",
    name: "Catálogo",
    kind: "slot",
    allowedFormats: ["display", "native"],
    description: "Banner dentro de la cuadrícula del catálogo.",
  },
  {
    key: "drama_page",
    name: "Ficha del drama",
    kind: "slot",
    allowedFormats: ["display", "native"],
    description: "Banner en la ficha, fuera del reproductor.",
  },
];

// Claves de `settings`. Cada una tendrá su esquema Zod en packages/contracts.
export const SETTINGS: { key: string; value: unknown; isPublic: boolean; description: string }[] = [
  { key: "site.name", value: "Tramia", isPublic: true, description: "Nombre visible de la plataforma" },
  { key: "playback.qualify_seconds", value: 30, isPublic: false, description: "Segundos vistos para una reproducción válida" },
  { key: "playback.qualify_ratio", value: 0.5, isPublic: false, description: "Fracción vista si el capítulo dura menos de 60 s" },
  { key: "video.external_hosts", value: [], isPublic: false, description: "Hosts autorizados para fuentes externas" },
  { key: "analytics.timezone", value: "America/Mexico_City", isPublic: false, description: "Zona horaria de los agregados diarios" },
  { key: "maintenance.enabled", value: false, isPublic: true, description: "Modo mantenimiento" },
];

// Almacenamiento de desarrollo: disco local servido por la API en /media.
// En producción se añade un proveedor S3 compatible (Cloudflare R2) con sus credenciales en variables
// de entorno con el prefijo de credentials_ref.
export const LOCAL_STORAGE = {
  key: "local",
  kind: "local",
  endpoint: "file://storage",
  region: null,
  bucket: "storage",
  publicBaseUrl: "http://localhost:4000/media",
  credentialsRef: "STORAGE_LOCAL",
};
