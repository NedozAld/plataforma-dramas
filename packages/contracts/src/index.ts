// Contratos compartidos entre la API, la web y el panel (esquemas Zod).
import { z } from "zod";

// ───────── Comunes ─────────

export const uuid = z.uuid();
export const slug = z.string().min(1).max(160).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Solo minúsculas, números y guiones");

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(24),
});

export type Paginated<T> = { items: T[]; page: number; pageSize: number; total: number };

export const contentStatus = z.enum(["draft", "published", "archived"]);
export const clientPlatform = z.enum(["web", "ios", "android"]);

// ───────── Autenticación ─────────

export const password = z.string().min(12, "Mínimo 12 caracteres").max(200);
export const registerBody = z.object({
  email: z.email().max(254),
  password,
  displayName: z.string().trim().min(1).max(60),
});
export const loginBody = z.object({ email: z.email(), password: z.string().min(1).max(200) });

export type PublicUser = {
  id: string;
  email: string;
  displayName: string;
  roles: string[];
  permissions: string[];
};

// ───────── Catálogo ─────────

export const catalogQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  genre: slug.optional(),
  category: slug.optional(),
  sort: z.enum(["recent", "popular", "title"]).default("recent"),
});

export type ImageRef = { url: string; width: number | null; height: number | null; alt: string | null };

export type DramaCard = {
  id: string;
  slug: string;
  title: string;
  synopsis: string;
  poster: ImageRef | null;
  episodeCount: number;
  genres: { slug: string; name: string }[];
};

export type EpisodeSummary = {
  id: string;
  number: number;
  title: string | null;
  durationSeconds: number | null;
  thumbnail: ImageRef | null;
};

export type DramaDetail = DramaCard & {
  originalTitle: string | null;
  description: string | null;
  countryCode: string | null;
  releaseYear: number | null;
  maturity: string;
  orientation: "vertical" | "horizontal";
  backdrop: ImageRef | null;
  categories: { slug: string; name: string }[];
  seasons: { id: string; number: number; title: string | null; episodes: EpisodeSummary[] }[];
};

export type PlaybackSource = {
  id: string;
  url: string;
  format: "hls" | "mp4" | "dash";
  quality: string;
  label: string | null;
};

export type EpisodePlayback = {
  episode: EpisodeSummary & { dramaId: string; dramaSlug: string; dramaTitle: string; seasonNumber: number };
  sources: PlaybackSource[];
  next: { id: string; number: number } | null;
  previous: { id: string; number: number } | null;
  resumeAtSeconds: number;
};

// ───────── Reproducción ─────────

export const startPlaybackBody = z.object({
  episodeId: uuid,
  sourceId: uuid.optional(),
  platform: clientPlatform.default("web"),
  positionSeconds: z.number().int().min(0).default(0),
});
export const heartbeatBody = z.object({
  positionSeconds: z.number().int().min(0),
  // Segundos reproducidos desde el último heartbeat (el servidor lo limita a lo plausible).
  watchedDeltaSeconds: z.number().int().min(0).max(120),
});
export const playbackEventBody = z.object({
  type: z.enum(["source_error", "source_switch", "complete", "end"]),
  positionSeconds: z.number().int().min(0).optional(),
  sourceId: uuid.optional(),
  errorCode: z.string().max(60).optional(),
});

// ───────── Publicidad ─────────

export const adBreakRequestBody = z.object({
  // Capítulo que va a empezar. La pausa se decide ANTES de empezarlo, nunca durante.
  nextEpisodeId: uuid,
  platform: clientPlatform.default("web"),
});

export type AdBreakDecision =
  | { show: false; reason: string }
  | {
      show: true;
      breakId: string;
      timeoutSeconds: number;
      units: { adUnitId: string; provider: string; format: string; unitRef: string }[];
    };

export const adBreakResultBody = z.object({
  status: z.enum(["completed", "skipped", "no_fill", "error", "timeout", "blocked"]),
  adUnitId: uuid.optional(),
  errorCode: z.string().max(60).optional(),
});

export type PublicAdConfig = {
  enabled: boolean;
  slots: { placement: string; units: { adUnitId: string; provider: string; format: string; unitRef: string }[] }[];
};

// ───────── Administración ─────────

export const dramaInput = z.object({
  slug,
  title: z.string().trim().min(1).max(200),
  originalTitle: z.string().trim().max(200).nullish(),
  synopsis: z.string().trim().min(1).max(600),
  description: z.string().max(10_000).nullish(),
  countryCode: z.string().regex(/^[A-Z]{2}$/).nullish(),
  releaseYear: z.number().int().min(1900).max(2100).nullish(),
  orientation: z.enum(["vertical", "horizontal"]).default("vertical"),
  maturity: z.enum(["all", "r13", "r16", "r18"]).default("all"),
  rightsHolder: z.string().trim().max(200).nullish(),
  licenseReference: z.string().trim().max(120).nullish(),
  licenseExpiresAt: z.iso.date().nullish(),
  genreIds: z.array(z.number().int()).max(10).default([]),
  primaryGenreId: z.number().int().nullish(),
  categoryIds: z.array(z.number().int()).max(10).default([]),
});

export const seasonInput = z.object({
  seasonNumber: z.number().int().min(1).max(999),
  title: z.string().trim().max(200).nullish(),
  synopsis: z.string().max(5000).nullish(),
});

export const episodeInput = z.object({
  episodeNumber: z.number().int().min(1).max(9999),
  title: z.string().trim().max(200).nullish(),
  synopsis: z.string().max(5000).nullish(),
  durationSeconds: z.number().int().min(1).max(36_000).nullish(),
  thumbnailAssetId: uuid.nullish(),
});

export const videoSourceInput = z.discriminatedUnion("sourceType", [
  z.object({
    sourceType: z.literal("external"),
    provider: z.string().trim().min(1).max(40),
    sourceUrl: z.url({ protocol: /^https$/ }).max(2048),
    format: z.enum(["hls", "mp4", "dash"]),
    quality: z.enum(["auto", "2160p", "1080p", "720p", "540p", "480p", "360p"]).default("auto"),
    label: z.string().max(40).nullish(),
    isActive: z.boolean().default(true),
  }),
  z.object({
    sourceType: z.literal("own"),
    mediaFileId: uuid,
    format: z.enum(["hls", "mp4"]),
    quality: z.enum(["auto", "2160p", "1080p", "720p", "540p", "480p", "360p"]).default("auto"),
    label: z.string().max(40).nullish(),
    isActive: z.boolean().default(true),
  }),
]);

export const taxonomyInput = z.object({
  slug,
  name: z.string().trim().min(1).max(80),
  description: z.string().max(1000).nullish(),
  sortOrder: z.number().int().min(0).max(1000).default(0),
  isActive: z.boolean().default(true),
});

export const adSettingsInput = z.object({
  adsEnabled: z.boolean(),
  episodesPerBreak: z.number().int().min(1).max(20),
  countRule: z.enum(["qualified", "started"]),
  sessionIdleMinutes: z.number().int().min(5).max(240),
  returnBehavior: z.enum(["new_cycle", "keep_cycle"]),
  persistentTtlHours: z.number().int().min(1).max(168),
  onFailure: z.enum(["retry_next_transition", "reset"]),
  maxAttemptsPerCycle: z.number().int().min(1).max(5),
  minSecondsBetweenBreaks: z.number().int().min(0).max(3600),
  breakTimeoutSeconds: z.number().int().min(3).max(30),
  noFillBehavior: z.enum(["continue", "fallback_then_continue"]),
});

export const adProviderInput = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]*$/).max(40),
  name: z.string().trim().min(1).max(80),
  status: z.enum(["draft", "pending_approval", "approved", "suspended", "disabled"]),
  // Solo datos públicos (ID de publisher, dominio...). Nunca tokens ni claves.
  publicConfig: z.record(z.string(), z.union([z.string().max(300), z.number(), z.boolean()])).default({}),
  credentialsRef: z.string().regex(/^[A-Z][A-Z0-9_]*$/).max(100).nullish(),
  notes: z.string().max(2000).nullish(),
});

export const adUnitInput = z.object({
  providerId: z.number().int(),
  key: z.string().regex(/^[a-z0-9_-]+$/).max(60),
  name: z.string().trim().min(1).max(100),
  format: z.enum(["vast_preroll", "display", "native", "interstitial"]),
  platform: clientPlatform,
  unitRef: z.string().trim().min(1).max(2048),
  isActive: z.boolean().default(true),
});

export const adPlacementInput = z.object({
  isActive: z.boolean(),
  units: z.array(z.object({ adUnitId: uuid, priority: z.number().int().min(1).max(50), isActive: z.boolean().default(true) })).max(20),
});
