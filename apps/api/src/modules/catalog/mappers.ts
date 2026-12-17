import type { DramaCard, EpisodeSummary, ImageRef } from "@tramia/contracts";
import type { Prisma } from "@tramia/db";

/** Include para resolver la URL pública de un asset de imagen. */
export const assetInclude = {
  files: {
    where: { role: { in: ["original", "image_variant", "thumbnail"] }, isPublic: true },
    include: { storage: true },
    orderBy: { width: "desc" },
  },
} satisfies Prisma.MediaAssetInclude;

type AssetWithFiles = Prisma.MediaAssetGetPayload<{ include: typeof assetInclude }>;

export function fileUrl(file: { objectKey: string; storage: { publicBaseUrl: string } }) {
  return `${file.storage.publicBaseUrl.replace(/\/$/, "")}/${file.objectKey}`;
}

export function imageRef(asset: AssetWithFiles | null | undefined, alt: string | null = null): ImageRef | null {
  if (!asset || asset.status !== "ready") return null;
  const file = asset.files.find((f) => f.role === "image_variant") ?? asset.files[0];
  if (!file) return null;
  return { url: fileUrl(file), width: file.width ?? asset.width, height: file.height ?? asset.height, alt };
}

export const cardInclude = {
  images: { where: { kind: "poster" }, include: { asset: { include: assetInclude } } },
  genres: { include: { genre: true }, orderBy: { isPrimary: "desc" } },
} satisfies Prisma.DramaInclude;

type DramaForCard = Prisma.DramaGetPayload<{ include: typeof cardInclude }>;

export function toCard(d: DramaForCard): DramaCard {
  const poster = d.images.find((i) => i.kind === "poster");
  return {
    id: d.id,
    slug: d.slug,
    title: d.title,
    synopsis: d.synopsis,
    poster: imageRef(poster?.asset, poster?.altText ?? d.title),
    episodeCount: d.publishedEpisodeCount,
    genres: d.genres.filter((g) => g.genre.isActive).map((g) => ({ slug: g.genre.slug, name: g.genre.name })),
  };
}

export const episodeInclude = { thumbnail: { include: assetInclude } } satisfies Prisma.EpisodeInclude;
type EpisodeForSummary = Prisma.EpisodeGetPayload<{ include: typeof episodeInclude }>;

export const toEpisodeSummary = (e: EpisodeForSummary): EpisodeSummary => ({
  id: e.id,
  number: e.episodeNumber,
  title: e.title,
  durationSeconds: e.durationSeconds,
  thumbnail: imageRef(e.thumbnail, e.title),
});

/** Condición de visibilidad pública de un drama. */
export const publishedDrama = { status: "published" } satisfies Prisma.DramaWhereInput;
