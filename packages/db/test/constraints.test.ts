// Comprueba que la base de datos aplica las reglas de docs/03-base-de-datos.md.
// Cada prueba corre dentro de una transacción que se deshace al final: no deja datos.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";

let db: pg.Client;

beforeAll(async () => {
  db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
});
afterAll(async () => {
  await db.end();
});
beforeEach(async () => {
  await db.query("BEGIN");
});
afterEach(async () => {
  await db.query("ROLLBACK");
});

const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query(sql, params)).rows[0] as T;

/** Ejecuta `sql` en un savepoint y devuelve el error de PostgreSQL (o falla si no hay error). */
async function rejects(sql: string, params: unknown[] = []): Promise<{ code: string; constraint?: string }> {
  await db.query("SAVEPOINT sp");
  try {
    await db.query(sql, params);
  } catch (error) {
    await db.query("ROLLBACK TO SAVEPOINT sp");
    return error as { code: string; constraint?: string };
  }
  throw new Error(`Se esperaba un error y la sentencia se aceptó: ${sql}`);
}

async function newDrama(overrides: Record<string, unknown> = {}) {
  const row = { slug: `d-${crypto.randomUUID().slice(0, 8)}`, title: "Drama de prueba", synopsis: "Sinopsis", ...overrides };
  const cols = Object.keys(row);
  return one<{ id: string }>(
    `INSERT INTO dramas (id, updated_at, ${cols.join(", ")})
     VALUES (gen_random_uuid(), now(), ${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
    Object.values(row),
  );
}

async function newEpisode() {
  const drama = await newDrama();
  const season = await one<{ id: string }>(
    `INSERT INTO seasons (id, drama_id, season_number, sort_order, updated_at)
     VALUES (gen_random_uuid(), $1, 1, 1, now()) RETURNING id`, [drama.id]);
  const episode = await one<{ id: string }>(
    `INSERT INTO episodes (id, season_id, drama_id, episode_number, updated_at)
     VALUES (gen_random_uuid(), $1, $2, 1, now()) RETURNING id`, [season.id, drama.id]);
  return { dramaId: drama.id, seasonId: season.id, episodeId: episode.id };
}

const insertSource = (episodeId: string, fields: Record<string, unknown>) => {
  const cols = Object.keys(fields);
  return `INSERT INTO video_sources (id, episode_id, updated_at, ${cols.join(", ")})
          VALUES (gen_random_uuid(), '${episodeId}', now(), ${cols.map((c) => pgLiteral(fields[c])).join(", ")})`;
};
const pgLiteral = (v: unknown) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

describe("seed", () => {
  it("crea los roles del sistema y super_admin tiene todos los permisos", async () => {
    const roles = await db.query("SELECT key FROM roles WHERE is_system ORDER BY key");
    expect(roles.rows.map((r) => r.key)).toEqual(["ads_manager", "analyst", "content_editor", "moderator", "super_admin"]);
    const r = await one<{ missing: string }>(`
      SELECT count(*)::text AS missing FROM permissions p
      WHERE NOT EXISTS (SELECT 1 FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
                        WHERE r.key = 'super_admin' AND rp.permission_id = p.id)`);
    expect(r.missing).toBe("0");
  });

  it("deja la publicidad desactivada y las ubicaciones inactivas", async () => {
    const s = await one<{ ads_enabled: boolean; episodes_per_break: number }>("SELECT * FROM ad_settings");
    expect(s).toMatchObject({ ads_enabled: false, episodes_per_break: 3 });
    const p = await db.query("SELECT key FROM ad_placements WHERE is_active");
    expect(p.rowCount).toBe(0);
  });

  it("crea el super_admin con contraseña Argon2id", async () => {
    const u = await one<{ password_hash: string; status: string }>(`
      SELECT u.password_hash, u.status FROM users u
      JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
      WHERE r.key = 'super_admin'`);
    expect(u.status).toBe("active");
    expect(u.password_hash).toMatch(/^\$argon2id\$/);
  });

  it("es idempotente", async () => {
    await db.query("ROLLBACK"); // el seed corre en otra conexión
    const count = async () =>
      (await one<{ n: string }>(`SELECT (SELECT count(*) FROM roles) + (SELECT count(*) FROM role_permissions)
        + (SELECT count(*) FROM genres) + (SELECT count(*) FROM users) + (SELECT count(*) FROM settings) AS n`)).n;
    const before = await count();
    const npx = process.platform === "win32" ? "npx.cmd" : "npx";
    execFileSync(`${npx} tsx prisma/seed.ts`, {
      cwd: path.resolve(import.meta.dirname, ".."),
      env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
      stdio: "pipe",
      shell: true,
    });
    expect(await count()).toBe(before);
    await db.query("BEGIN");
  }, 60_000);
});

describe("contenido", () => {
  it("no publica un drama sin titular de derechos", async () => {
    const e = await rejects(`INSERT INTO dramas (id, slug, title, synopsis, status, published_at, updated_at)
      VALUES (gen_random_uuid(), 'sin-derechos', 'X', 'Y', 'published', now(), now())`);
    expect(e.constraint).toBe("dramas_rights_ck");
    await newDrama({ status: "published", published_at: new Date(), rights_holder: "Estudio Ejemplo" });
  });

  it("valida el formato del slug", async () => {
    const e = await rejects(`INSERT INTO dramas (id, slug, title, synopsis, updated_at)
      VALUES (gen_random_uuid(), 'Con Espacios', 'X', 'Y', now())`);
    expect(e.constraint).toBe("dramas_slug_ck");
  });

  it("la FK compuesta impide un capítulo con un drama distinto al de su temporada", async () => {
    const { seasonId } = await newEpisode();
    const other = await newDrama();
    const e = await rejects(`INSERT INTO episodes (id, season_id, drama_id, episode_number, updated_at)
      VALUES (gen_random_uuid(), $1, $2, 2, now())`, [seasonId, other.id]);
    expect(e.code).toBe("23503");
  });

  it("permite un solo póster por drama", async () => {
    const { id } = await newDrama();
    const asset = () => one<{ id: string }>(
      `INSERT INTO media_assets (id, kind, updated_at) VALUES (gen_random_uuid(), 'image', now()) RETURNING id`);
    const a1 = await asset();
    const a2 = await asset();
    await db.query(`INSERT INTO drama_images (id, drama_id, asset_id, kind, updated_at) VALUES (gen_random_uuid(), $1, $2, 'poster', now())`, [id, a1.id]);
    const e = await rejects(`INSERT INTO drama_images (id, drama_id, asset_id, kind, updated_at) VALUES (gen_random_uuid(), $1, $2, 'poster', now())`, [id, a2.id]);
    expect(e.constraint).toBe("drama_images_one_poster_uq");
  });

  it("la búsqueda ignora tildes y mayúsculas", async () => {
    const { id } = await newDrama({ title: "El Corazón del Dragón", synopsis: "Una venganza en la corte" });
    const r = await db.query(
      `SELECT id FROM dramas WHERE search_vector @@ websearch_to_tsquery('spanish', f_unaccent('corazon dragon'))`);
    expect(r.rows.map((x) => x.id)).toContain(id);
    const t = await db.query(`SELECT id FROM dramas WHERE f_unaccent(title) ILIKE f_unaccent('%corazon%')`);
    expect(t.rows.map((x) => x.id)).toContain(id);
  });
});

describe("fuentes de vídeo", () => {
  it("acepta una fuente externa https", async () => {
    const { episodeId } = await newEpisode();
    await db.query(insertSource(episodeId, {
      source_type: "external", provider: "cdn_socio", source_url: "https://video.ejemplo.com/a/master.m3u8",
      format: "hls", priority: 1,
    }));
  });

  it.each([
    ["URL http", { source_type: "external", source_url: "http://video.ejemplo.com/a.m3u8" }],
    ["URL javascript:", { source_type: "external", source_url: "javascript:alert(1)" }],
    ["externa sin URL", { source_type: "external", source_url: null }],
    ["propia sin archivo", { source_type: "own", source_url: null }],
    ["propia con URL", { source_type: "own", source_url: "https://video.ejemplo.com/a.m3u8" }],
  ])("rechaza %s", async (_name, fields) => {
    const { episodeId } = await newEpisode();
    const e = await rejects(insertSource(episodeId, { provider: "x", format: "hls", priority: 1, ...fields }));
    expect(e.constraint).toBe("video_sources_kind_ck");
  });

  it("permite intercambiar prioridades en una transacción (único diferible)", async () => {
    const { episodeId } = await newEpisode();
    const base = { source_type: "external", provider: "p", format: "hls" };
    await db.query(insertSource(episodeId, { ...base, source_url: "https://a.ejemplo.com/1.m3u8", priority: 1 }));
    await db.query(insertSource(episodeId, { ...base, source_url: "https://b.ejemplo.com/2.m3u8", priority: 2 }));
    await db.query(`UPDATE video_sources SET priority = 3 - priority WHERE episode_id = $1`, [episodeId]);
    await db.query("SET CONSTRAINTS ALL IMMEDIATE"); // fuerza la comprobación ahora
    const r = await db.query(`SELECT source_url FROM video_sources WHERE episode_id = $1 ORDER BY priority`, [episodeId]);
    expect(r.rows[0].source_url).toBe("https://b.ejemplo.com/2.m3u8");
  });

  it("rechaza dos fuentes con la misma prioridad al confirmar", async () => {
    const { episodeId } = await newEpisode();
    const base = { source_type: "external", provider: "p", format: "hls", priority: 1 };
    await db.query(insertSource(episodeId, { ...base, source_url: "https://a.ejemplo.com/1.m3u8" }));
    await db.query(insertSource(episodeId, { ...base, source_url: "https://b.ejemplo.com/2.m3u8" }));
    const e = await rejects("SET CONSTRAINTS ALL IMMEDIATE");
    expect(e.constraint).toBe("video_sources_priority_uq");
  });
});

describe("publicidad", () => {
  it("una pausa entre capítulos no admite banners", async () => {
    const e = await rejects(`UPDATE ad_placements SET allowed_formats = ARRAY['display']::ad_format[] WHERE key = 'episode_transition'`);
    expect(e.constraint).toBe("ad_placements_break_formats_ck");
  });

  it("un espacio en página no admite pre-roll", async () => {
    const e = await rejects(`UPDATE ad_placements SET allowed_formats = ARRAY['vast_preroll']::ad_format[] WHERE key = 'home_feed'`);
    expect(e.constraint).toBe("ad_placements_slot_formats_ck");
  });

  it("ad_settings tiene una sola fila y valores en rango", async () => {
    const e1 = await rejects(`INSERT INTO ad_settings (id, updated_at) VALUES (2, now())`);
    expect(e1.constraint).toBe("ad_settings_single_row_ck");
    const e2 = await rejects(`UPDATE ad_settings SET episodes_per_break = 0`);
    expect(e2.constraint).toBe("ad_settings_episodes_ck");
    const e3 = await rejects(`UPDATE ad_settings SET break_timeout_seconds = 60`);
    expect(e3.constraint).toBe("ad_settings_timeout_ck");
  });

  it("credentials_ref solo admite el nombre de una variable, no un valor", async () => {
    const e = await rejects(`INSERT INTO ad_providers (key, name, credentials_ref, updated_at)
      VALUES ('prueba', 'Prueba', 'sk_live_abc123', now())`);
    expect(e.constraint).toBe("ad_providers_credentials_ref_ck");
  });

  it("un tag VAST debe ser https", async () => {
    const p = await one<{ id: number }>(`INSERT INTO ad_providers (key, name, updated_at) VALUES ('vast_test', 'V', now()) RETURNING id`);
    const e = await rejects(`INSERT INTO ad_units (id, provider_id, key, name, format, platform, unit_ref, updated_at)
      VALUES (gen_random_uuid(), $1, 'u1', 'U', 'vast_preroll', 'web', 'http://ads.ejemplo.com/vast.xml', now())`, [p.id]);
    expect(e.constraint).toBe("ad_units_vast_https_ck");
  });
});

describe("auditoría", () => {
  it("es de solo inserción", async () => {
    const { id } = await one<{ id: string }>(
      `INSERT INTO admin_audit_logs (action, entity_type) VALUES ('drama.create', 'drama') RETURNING id`);
    expect((await rejects(`UPDATE admin_audit_logs SET action = 'x' WHERE id = $1`, [id])).code).toBe("42501");
    expect((await rejects(`DELETE FROM admin_audit_logs WHERE id = $1`, [id])).code).toBe("42501");
    expect((await rejects(`TRUNCATE admin_audit_logs`)).code).toBe("42501");
  });
});

describe("tablas de eventos particionadas", () => {
  it.each(["playback_sessions", "playback_events", "viewer_daily_activity", "ad_breaks", "ad_events"])(
    "%s tiene partición para el mes actual y los próximos",
    async (table) => {
      const r = await one<{ n: number }>(`
        SELECT count(*)::int AS n FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
        WHERE i.inhparent = $1::regclass
          AND c.relname IN ($1 || '_p' || to_char(now(), 'YYYYMM'),
                            $1 || '_p' || to_char(now() + interval '3 months', 'YYYYMM'))`, [table]);
      expect(r.n).toBe(2);
    },
  );

  it("acepta eventos del mes actual y rechaza fechas sin partición", async () => {
    const sql = `INSERT INTO playback_sessions (id, started_at, episode_id, drama_id, viewer_key, platform, episode_duration_seconds)
      VALUES (gen_random_uuid(), $1, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'web', 120)`;
    await db.query(sql, [new Date()]);
    const e = await rejects(sql, ["2100-01-01T00:00:00Z"]);
    expect(e.code).toBe("23514"); // no partition of relation found for row
  });

  it("create_monthly_partitions es idempotente", async () => {
    const r = await one<{ n: number }>(`SELECT create_monthly_partitions('ad_events', now()::date, 2) AS n`);
    expect(r.n).toBe(0);
  });
});
