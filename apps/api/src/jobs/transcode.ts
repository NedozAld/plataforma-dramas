// Transcodificación a HLS con FFmpeg (docs/05). Escalera de calidades según el original;
// nunca se escala hacia arriba. Los segmentos y listas se suben al almacenamiento.
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PrismaClient } from "@tramia/db";
import type { Storage } from "../lib/storage.ts";

const LADDER = [
  { height: 360, videoKbps: 800, audioKbps: 96 },
  { height: 540, videoKbps: 1600, audioKbps: 128 },
  { height: 720, videoKbps: 2800, audioKbps: 128 },
  { height: 1080, videoKbps: 5000, audioKbps: 160 },
];

function run(cmd: string, args: string[], onStderr?: (line: string) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => {
      err += d;
      if (err.length > 20_000) err = err.slice(-10_000);
      onStderr?.(String(d));
    });
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} terminó con código ${code}: ${err.slice(-800)}`))));
  });
}

async function probe(file: string) {
  const out = await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file]);
  const info = JSON.parse(out) as { format: { duration?: string }; streams: { codec_type: string; width?: number; height?: number; codec_name?: string }[] };
  const video = info.streams.find((s) => s.codec_type === "video");
  if (!video?.width || !video.height) throw new Error("El archivo no tiene una pista de vídeo válida");
  return {
    width: video.width,
    height: video.height,
    duration: Number(info.format.duration ?? 0),
    hasAudio: info.streams.some((s) => s.codec_type === "audio"),
  };
}

export async function transcodeHls(db: PrismaClient, storage: Storage, jobId: string, assetId: string, onProgress: (p: number) => Promise<void>) {
  const original = await db.mediaFile.findFirst({ where: { assetId, role: "original" } });
  if (!original) throw new Error("Falta el archivo original");
  await db.videoProcessingJob.update({ where: { id: jobId }, data: { status: "running", attempts: { increment: 1 } } });
  await db.mediaAsset.update({ where: { id: assetId }, data: { status: "processing" } });

  const work = await mkdtemp(path.join(tmpdir(), "tramia-hls-"));
  try {
    const input = storage.localPath(original.objectKey);
    const meta = await probe(input);
    // Vídeo vertical: la «altura» de la escalera se aplica al lado corto.
    const shortSide = Math.min(meta.width, meta.height);
    const rungs = LADDER.filter((r) => r.height <= shortSide);
    if (rungs.length === 0) rungs.push(LADDER[0]!);
    const vertical = meta.height > meta.width;

    const args = ["-y", "-i", input, "-preset", "veryfast", "-sc_threshold", "0", "-g", "48", "-keyint_min", "48"];
    rungs.forEach((r, i) => {
      const scale = vertical ? `scale=${r.height}:-2` : `scale=-2:${r.height}`;
      args.push("-map", "0:v:0");
      if (meta.hasAudio) args.push("-map", "0:a:0");
      args.push(`-filter:v:${i}`, scale, `-c:v:${i}`, "libx264", `-b:v:${i}`, `${r.videoKbps}k`, `-maxrate:v:${i}`, `${Math.round(r.videoKbps * 1.07)}k`, `-bufsize:v:${i}`, `${r.videoKbps * 2}k`);
      if (meta.hasAudio) args.push(`-c:a:${i}`, "aac", `-b:a:${i}`, `${r.audioKbps}k`, "-ac", "2");
    });
    const streamMap = rungs.map((_, i) => (meta.hasAudio ? `v:${i},a:${i},name:${rungs[i]!.height}p` : `v:${i},name:${rungs[i]!.height}p`)).join(" ");
    args.push(
      "-f", "hls", "-hls_time", "6", "-hls_playlist_type", "vod", "-hls_flags", "independent_segments",
      "-hls_segment_filename", path.join(work, "%v", "seg_%04d.ts"),
      "-master_pl_name", "master.m3u8", "-var_stream_map", streamMap,
      path.join(work, "%v", "index.m3u8"),
    );

    let lastReport = 0;
    await run("ffmpeg", args, (chunk) => {
      const m = /time=(\d+):(\d+):(\d+\.\d+)/.exec(chunk);
      if (!m || !meta.duration) return;
      const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      const p = Math.min(99, Math.round((t / meta.duration) * 100));
      if (p - lastReport >= 5) {
        lastReport = p;
        void onProgress(p);
      }
    });

    // Subida: master en la raíz de hls/, cada calidad en su carpeta.
    const prefix = `videos/${assetId}/hls`;
    const provider = await db.storageProvider.findUniqueOrThrow({ where: { key: storage.providerKey } });
    await storage.remove(prefix);
    await storage.put(`${prefix}/master.m3u8`, createReadStream(path.join(work, "master.m3u8")));
    for (const r of rungs) {
      const dir = path.join(work, `${r.height}p`);
      for (const f of await readdir(dir)) await storage.put(`${prefix}/${r.height}p/${f}`, createReadStream(path.join(dir, f)));
    }

    await db.$transaction(async (tx) => {
      await tx.mediaFile.deleteMany({ where: { assetId, role: { in: ["hls_master", "hls_variant"] } } });
      await tx.mediaFile.create({
        data: { assetId, storageProviderId: provider.id, role: "hls_master", objectKey: `${prefix}/master.m3u8`, mimeType: "application/vnd.apple.mpegurl", format: "hls", isPublic: true, width: meta.width, height: meta.height },
      });
      for (const r of rungs) {
        await tx.mediaFile.create({
          data: { assetId, storageProviderId: provider.id, role: "hls_variant", objectKey: `${prefix}/${r.height}p/index.m3u8`, mimeType: "application/vnd.apple.mpegurl", format: "hls", isPublic: true, height: r.height, bitrateKbps: r.videoKbps, codec: "h264" },
        });
      }
      await tx.mediaAsset.update({
        where: { id: assetId },
        data: { status: "ready", readyAt: new Date(), width: meta.width, height: meta.height, durationSeconds: meta.duration.toFixed(3), errorMessage: null },
      });
      await tx.videoProcessingJob.update({ where: { id: jobId }, data: { status: "succeeded", progress: 100, finishedAt: new Date() } });
    });
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error).slice(0, 2000);
    await db.videoProcessingJob.update({ where: { id: jobId }, data: { status: "failed", errorMessage: message, finishedAt: new Date() } });
    await db.mediaAsset.update({ where: { id: assetId }, data: { status: "failed", errorMessage: message } });
    throw error;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
