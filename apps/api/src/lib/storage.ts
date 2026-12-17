// Almacenamiento de objetos. En desarrollo, disco local; en producción, S3 compatible
// (Cloudflare R2) con la misma interfaz. La base solo guarda la clave del objeto.
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";

export interface Storage {
  readonly providerKey: string;
  put(key: string, body: Readable): Promise<{ sizeBytes: number }>;
  open(key: string): Promise<{ stream: Readable; contentType: string } | null>;
  remove(prefix: string): Promise<void>;
  localPath(key: string): string;
}

const TYPES: Record<string, string> = {
  ".m3u8": "application/vnd.apple.mpegurl",
  ".ts": "video/mp2t",
  ".m4s": "video/iso.segment",
  ".mp4": "video/mp4",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
};

export const contentTypeFor = (key: string) => TYPES[path.extname(key).toLowerCase()] ?? "application/octet-stream";

/** Claves seguras: sin rutas absolutas, sin «..» y solo caracteres conocidos. */
export function assertSafeKey(key: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,400}$/.test(key) || key.includes("..") || key.includes("//")) {
    throw new Error(`Clave de objeto no válida: ${key}`);
  }
}

export class LocalDiskStorage implements Storage {
  readonly providerKey = "local";
  private root: string;

  constructor(dir: string) {
    this.root = path.resolve(dir);
  }

  localPath(key: string) {
    assertSafeKey(key);
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Ruta fuera del almacenamiento");
    return full;
  }

  async put(key: string, body: Readable) {
    const full = this.localPath(key);
    await mkdir(path.dirname(full), { recursive: true });
    await pipeline(body, createWriteStream(full));
    return { sizeBytes: (await stat(full)).size };
  }

  async open(key: string) {
    let full: string;
    try {
      full = this.localPath(key);
      const s = await stat(full);
      if (!s.isFile()) return null;
    } catch {
      return null;
    }
    return { stream: createReadStream(full), contentType: contentTypeFor(key) };
  }

  async remove(prefix: string) {
    await rm(this.localPath(prefix), { recursive: true, force: true });
  }
}
