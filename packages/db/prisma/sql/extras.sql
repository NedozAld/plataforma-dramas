-- ════════════════════════════════════════════════════════════════════════
-- SQL que Prisma no puede expresar. Se añade al final de la migración inicial
-- (prisma/migrations/*_init/migration.sql). Diseño: docs/03-base-de-datos.md.
-- ════════════════════════════════════════════════════════════════════════

-- ───────────── Checks: usuarios y seguridad ─────────────

ALTER TABLE "users"
  ADD CONSTRAINT "users_deleted_ck" CHECK ((status = 'deleted') = (deleted_at IS NOT NULL)),
  ADD CONSTRAINT "users_password_ck" CHECK (password_hash IS NOT NULL OR status = 'deleted'),
  ADD CONSTRAINT "users_failed_login_ck" CHECK (failed_login_count >= 0),
  ADD CONSTRAINT "users_display_name_ck" CHECK (length(btrim(display_name)) > 0);

ALTER TABLE "roles"
  ADD CONSTRAINT "roles_key_ck" CHECK (key ~ '^[a-z][a-z0-9_]*$');

ALTER TABLE "permissions"
  ADD CONSTRAINT "permissions_key_ck" CHECK (key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$');

ALTER TABLE "sessions"
  ADD CONSTRAINT "sessions_expiry_ck" CHECK (expires_at > created_at),
  ADD CONSTRAINT "sessions_token_hash_ck" CHECK (octet_length(token_hash) = 32);

ALTER TABLE "auth_tokens"
  ADD CONSTRAINT "auth_tokens_expiry_ck" CHECK (expires_at > created_at),
  ADD CONSTRAINT "auth_tokens_token_hash_ck" CHECK (octet_length(token_hash) = 32);

-- ───────────── Checks: contenido ─────────────

ALTER TABLE "dramas"
  ADD CONSTRAINT "dramas_slug_ck" CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT "dramas_country_ck" CHECK (country_code ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT "dramas_release_year_ck" CHECK (release_year BETWEEN 1900 AND 2100),
  ADD CONSTRAINT "dramas_published_at_ck" CHECK (status <> 'published' OR published_at IS NOT NULL),
  -- No se publica un drama sin titular de derechos registrado.
  ADD CONSTRAINT "dramas_rights_ck" CHECK (status <> 'published' OR rights_holder IS NOT NULL),
  ADD CONSTRAINT "dramas_episode_count_ck" CHECK (published_episode_count >= 0),
  ADD CONSTRAINT "dramas_title_ck" CHECK (length(btrim(title)) > 0);

ALTER TABLE "drama_slug_history"
  ADD CONSTRAINT "drama_slug_history_slug_ck" CHECK (old_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

ALTER TABLE "genres"
  ADD CONSTRAINT "genres_slug_ck" CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

ALTER TABLE "categories"
  ADD CONSTRAINT "categories_slug_ck" CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

ALTER TABLE "drama_images"
  ADD CONSTRAINT "drama_images_position_ck" CHECK (position >= 0);

ALTER TABLE "seasons"
  ADD CONSTRAINT "seasons_number_ck" CHECK (season_number > 0),
  ADD CONSTRAINT "seasons_published_at_ck" CHECK (status <> 'published' OR published_at IS NOT NULL);

ALTER TABLE "episodes"
  ADD CONSTRAINT "episodes_number_ck" CHECK (episode_number > 0),
  ADD CONSTRAINT "episodes_duration_ck" CHECK (duration_seconds > 0),
  ADD CONSTRAINT "episodes_published_at_ck" CHECK (status <> 'published' OR published_at IS NOT NULL),
  -- Un capítulo publicado necesita duración (la usan las reglas de vista cualificada).
  ADD CONSTRAINT "episodes_publish_duration_ck" CHECK (status <> 'published' OR duration_seconds IS NOT NULL);

ALTER TABLE "featured_items"
  ADD CONSTRAINT "featured_items_dates_ck" CHECK (ends_at IS NULL OR ends_at > starts_at),
  ADD CONSTRAINT "featured_items_position_ck" CHECK (position >= 0);

-- ───────────── Checks: multimedia ─────────────

ALTER TABLE "storage_providers"
  -- Solo el NOMBRE del prefijo de las variables de entorno, nunca la credencial.
  ADD CONSTRAINT "storage_providers_credentials_ref_ck" CHECK (credentials_ref ~ '^[A-Z][A-Z0-9_]*$');

ALTER TABLE "media_assets"
  ADD CONSTRAINT "media_assets_dimensions_ck" CHECK ((width IS NULL OR width > 0) AND (height IS NULL OR height > 0)),
  ADD CONSTRAINT "media_assets_duration_ck" CHECK (duration_seconds IS NULL OR duration_seconds > 0);

ALTER TABLE "media_files"
  ADD CONSTRAINT "media_files_size_ck" CHECK (size_bytes >= 0),
  ADD CONSTRAINT "media_files_checksum_ck" CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "media_files_object_key_ck" CHECK (object_key !~ '^/' AND object_key !~ '\.\.');

ALTER TABLE "video_processing_jobs"
  ADD CONSTRAINT "video_processing_jobs_attempts_ck" CHECK (attempts BETWEEN 0 AND 10),
  ADD CONSTRAINT "video_processing_jobs_progress_ck" CHECK (progress BETWEEN 0 AND 100),
  ADD CONSTRAINT "video_processing_jobs_dates_ck" CHECK (finished_at IS NULL OR finished_at >= started_at);

ALTER TABLE "video_sources"
  -- Una externa tiene URL https válida y ningún archivo; una propia tiene archivo y ninguna URL.
  ADD CONSTRAINT "video_sources_kind_ck" CHECK (
    (source_type = 'external'
       AND source_url IS NOT NULL
       AND media_file_id IS NULL
       AND source_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?/\S*$')
    OR
    (source_type = 'own'
       AND media_file_id IS NOT NULL
       AND source_url IS NULL)
  ),
  ADD CONSTRAINT "video_sources_quality_ck" CHECK (quality IN ('auto', '2160p', '1080p', '720p', '540p', '480p', '360p')),
  ADD CONSTRAINT "video_sources_priority_ck" CHECK (priority >= 1);

-- ───────────── Checks: biblioteca y reproducción ─────────────

ALTER TABLE "watch_history"
  ADD CONSTRAINT "watch_history_position_ck" CHECK (position_seconds >= 0),
  ADD CONSTRAINT "watch_history_duration_ck" CHECK (duration_seconds > 0),
  ADD CONSTRAINT "watch_history_count_ck" CHECK (watch_count >= 1);

ALTER TABLE "playback_sessions"
  ADD CONSTRAINT "playback_sessions_seconds_ck" CHECK (
    watched_seconds >= 0 AND start_position_seconds >= 0 AND max_position_seconds >= 0
    AND episode_duration_seconds > 0),
  ADD CONSTRAINT "playback_sessions_country_ck" CHECK (country_code ~ '^[A-Z]{2}$');

ALTER TABLE "viewer_daily_activity"
  ADD CONSTRAINT "viewer_daily_activity_views_ck" CHECK (views >= 0);

-- ───────────── Checks: publicidad ─────────────

ALTER TABLE "ad_providers"
  ADD CONSTRAINT "ad_providers_key_ck" CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  -- Solo el NOMBRE de la variable de entorno del token, nunca el valor.
  ADD CONSTRAINT "ad_providers_credentials_ref_ck" CHECK (credentials_ref ~ '^[A-Z][A-Z0-9_]*$'),
  ADD CONSTRAINT "ad_providers_public_config_ck" CHECK (jsonb_typeof(public_config) = 'object');

ALTER TABLE "ad_units"
  ADD CONSTRAINT "ad_units_vast_https_ck" CHECK (format <> 'vast_preroll' OR unit_ref ~ '^https://');

ALTER TABLE "ad_placements"
  ADD CONSTRAINT "ad_placements_formats_ck" CHECK (cardinality(allowed_formats) > 0),
  -- Una pausa entre capítulos solo admite formatos de pausa…
  ADD CONSTRAINT "ad_placements_break_formats_ck"
    CHECK (kind <> 'break' OR allowed_formats <@ ARRAY['vast_preroll', 'interstitial']::ad_format[]),
  -- …y un espacio en página, solo banners.
  ADD CONSTRAINT "ad_placements_slot_formats_ck"
    CHECK (kind <> 'slot' OR allowed_formats <@ ARRAY['display', 'native']::ad_format[]);

ALTER TABLE "ad_placement_units"
  ADD CONSTRAINT "ad_placement_units_priority_ck" CHECK (priority >= 1);

ALTER TABLE "ad_settings"
  ADD CONSTRAINT "ad_settings_single_row_ck" CHECK (id = 1),
  ADD CONSTRAINT "ad_settings_episodes_ck" CHECK (episodes_per_break BETWEEN 1 AND 20),
  ADD CONSTRAINT "ad_settings_idle_ck" CHECK (session_idle_minutes BETWEEN 5 AND 240),
  ADD CONSTRAINT "ad_settings_ttl_ck" CHECK (persistent_ttl_hours BETWEEN 1 AND 168),
  ADD CONSTRAINT "ad_settings_attempts_ck" CHECK (max_attempts_per_cycle BETWEEN 1 AND 5),
  ADD CONSTRAINT "ad_settings_min_gap_ck" CHECK (min_seconds_between_breaks BETWEEN 0 AND 3600),
  ADD CONSTRAINT "ad_settings_timeout_ck" CHECK (break_timeout_seconds BETWEEN 3 AND 30);

ALTER TABLE "ad_breaks"
  ADD CONSTRAINT "ad_breaks_counter_ck" CHECK (counter_value >= 0 AND attempt_number >= 1 AND attempts >= 0);

ALTER TABLE "ad_report_imports"
  ADD CONSTRAINT "ad_report_imports_period_ck" CHECK (period_end >= period_start);

ALTER TABLE "ad_provider_reports"
  ADD CONSTRAINT "ad_provider_reports_amounts_ck" CHECK (impressions >= 0 AND clicks >= 0 AND revenue >= 0),
  ADD CONSTRAINT "ad_provider_reports_currency_ck" CHECK (currency ~ '^[A-Z]{3}$');

-- ───────────── Búsqueda: autocompletado por trigramas ─────────────

CREATE INDEX "dramas_title_trgm_idx" ON "dramas" USING GIN (f_unaccent(title) gin_trgm_ops);

-- ───────────── Auditoría: solo inserción ─────────────
-- Un trigger (y no solo permisos) para que valga también con el rol propietario.

CREATE FUNCTION admin_audit_logs_append_only() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs es de solo inserción (% no permitido)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER "admin_audit_logs_no_update_delete"
  BEFORE UPDATE OR DELETE ON "admin_audit_logs"
  FOR EACH ROW EXECUTE FUNCTION admin_audit_logs_append_only();

CREATE TRIGGER "admin_audit_logs_no_truncate"
  BEFORE TRUNCATE ON "admin_audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION admin_audit_logs_append_only();

-- ───────────── Particiones mensuales ─────────────
-- Crea las particiones de `months` meses a partir del mes de `from_month`.
-- Es idempotente: el job diario del worker la llama para tener siempre meses por delante.

CREATE FUNCTION create_monthly_partitions(parent regclass, from_month date, months integer)
  RETURNS integer
  LANGUAGE plpgsql AS $$
DECLARE
  start_day date := date_trunc('month', from_month)::date;
  part_name text;
  created integer := 0;
BEGIN
  IF months < 1 OR months > 36 THEN
    RAISE EXCEPTION 'months debe estar entre 1 y 36';
  END IF;
  FOR i IN 0 .. months - 1 LOOP
    part_name := format('%s_p%s', parent::text, to_char(start_day + make_interval(months => i), 'YYYYMM'));
    IF to_regclass(part_name) IS NULL THEN
      EXECUTE format(
        'CREATE TABLE %I PARTITION OF %s FOR VALUES FROM (%L) TO (%L)',
        part_name, parent,
        start_day + make_interval(months => i),
        start_day + make_interval(months => i + 1));
      created := created + 1;
    END IF;
  END LOOP;
  RETURN created;
END $$;

-- Borra las particiones cuyo mes termina antes de `before_month` (retención).
CREATE FUNCTION drop_monthly_partitions_before(parent regclass, before_month date)
  RETURNS integer
  LANGUAGE plpgsql AS $$
DECLARE
  part record;
  limit_name text := format('%s_p%s', parent::text, to_char(date_trunc('month', before_month), 'YYYYMM'));
  dropped integer := 0;
BEGIN
  FOR part IN
    SELECT c.relname
    FROM pg_inherits i
    JOIN pg_class c ON c.oid = i.inhrelid
    WHERE i.inhparent = parent
      AND c.relname ~ '_p[0-9]{6}$'
      AND c.relname < limit_name
  LOOP
    EXECUTE format('DROP TABLE %I', part.relname);
    dropped := dropped + 1;
  END LOOP;
  RETURN dropped;
END $$;

-- Mes anterior, actual y 6 por delante. Sin partición por defecto: una fila fuera de rango
-- falla en vez de quedar escondida, y el job avisa si faltan meses.
SELECT create_monthly_partitions('playback_sessions', (now() - interval '1 month')::date, 8);
SELECT create_monthly_partitions('playback_events', (now() - interval '1 month')::date, 8);
SELECT create_monthly_partitions('viewer_daily_activity', (now() - interval '1 month')::date, 8);
SELECT create_monthly_partitions('ad_breaks', (now() - interval '1 month')::date, 8);
SELECT create_monthly_partitions('ad_events', (now() - interval '1 month')::date, 8);
