import { createHash, randomBytes } from "node:crypto";

/** Token opaco de 256 bits para el cliente; en la base solo se guarda su SHA-256. */
export function newToken(): { token: string; hash: Uint8Array<ArrayBuffer> } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export const hashToken = (token: string): Uint8Array<ArrayBuffer> => new Uint8Array(createHash("sha256").update(token).digest());
