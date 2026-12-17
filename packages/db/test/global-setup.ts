// Prepara una base de datos temporal para las pruebas: la crea vacía, aplica las migraciones
// y el seed, y la borra al terminar. Nunca reinicia ni borra una base existente.
// TEST_DATABASE_URL solo se usa para conectarse y saber el servidor y el usuario (necesita CREATEDB).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { config as loadEnv } from "dotenv";
import pg from "pg";

export default async function setup() {
  loadEnv({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error("Falta TEST_DATABASE_URL en .env");

  const dbName = `tramia_tmp_${Date.now()}_${randomBytes(3).toString("hex")}`;
  const url = new URL(base);
  url.pathname = `/${dbName}`;
  const testUrl = url.toString();

  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${dbName}" TEMPLATE template0 ENCODING 'UTF8'`);
  await admin.end();

  process.env.TEST_DATABASE_URL = testUrl;
  const env = { ...process.env, DATABASE_URL: testUrl };
  const cwd = path.resolve(import.meta.dirname, "..");
  const npx = process.platform === "win32" ? "npx.cmd" : "npx";
  const run = (args: string[]) =>
    execFileSync(`${npx} ${args.join(" ")}`, { cwd, env, stdio: "pipe", shell: true });
  run(["prisma", "migrate", "deploy"]);
  run(["tsx", "prisma/seed.ts"]);

  return async () => {
    const cleanup = new pg.Client({ connectionString: base });
    await cleanup.connect();
    // Solo se borra la base temporal creada arriba.
    await cleanup.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await cleanup.end();
  };
}
