-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- ═══ Añadido a mano (scripts/build-init-migration.py): extensiones y búsqueda ═══
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- unaccent() no es IMMUTABLE; este envoltorio fija el diccionario y sí lo es,
-- así se puede usar en columnas generadas e índices.
CREATE FUNCTION f_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;


-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('pending_verification', 'active', 'suspended', 'deleted');

-- CreateEnum
CREATE TYPE "session_kind" AS ENUM ('web', 'admin', 'mobile');

-- CreateEnum
CREATE TYPE "auth_token_purpose" AS ENUM ('email_verification', 'password_reset');

-- CreateEnum
CREATE TYPE "content_status" AS ENUM ('draft', 'published', 'archived');

-- CreateEnum
CREATE TYPE "video_orientation" AS ENUM ('vertical', 'horizontal');

-- CreateEnum
CREATE TYPE "maturity_rating" AS ENUM ('all', '13', '16', '18');

-- CreateEnum
CREATE TYPE "image_kind" AS ENUM ('poster', 'backdrop', 'gallery', 'promo');

-- CreateEnum
CREATE TYPE "media_kind" AS ENUM ('image', 'video');

-- CreateEnum
CREATE TYPE "media_status" AS ENUM ('pending_upload', 'uploaded', 'processing', 'ready', 'failed', 'deleted');

-- CreateEnum
CREATE TYPE "media_file_role" AS ENUM ('original', 'hls_master', 'hls_variant', 'image_variant', 'thumbnail');

-- CreateEnum
CREATE TYPE "processing_job_type" AS ENUM ('probe', 'transcode_hls', 'image_variants', 'thumbnail');

-- CreateEnum
CREATE TYPE "job_status" AS ENUM ('queued', 'running', 'succeeded', 'failed', 'cancelled');

-- CreateEnum
CREATE TYPE "video_source_type" AS ENUM ('external', 'own');

-- CreateEnum
CREATE TYPE "video_format" AS ENUM ('hls', 'mp4', 'dash');

-- CreateEnum
CREATE TYPE "client_platform" AS ENUM ('web', 'ios', 'android');

-- CreateEnum
CREATE TYPE "playback_event_type" AS ENUM ('start', 'first_frame', 'pause', 'resume', 'seek', 'source_error', 'source_switch', 'complete', 'end');

-- CreateEnum
CREATE TYPE "stats_period" AS ENUM ('week', 'month');

-- CreateEnum
CREATE TYPE "ad_provider_status" AS ENUM ('draft', 'pending_approval', 'approved', 'suspended', 'disabled');

-- CreateEnum
CREATE TYPE "ad_format" AS ENUM ('vast_preroll', 'display', 'native', 'interstitial');

-- CreateEnum
CREATE TYPE "ad_placement_kind" AS ENUM ('break', 'slot');

-- CreateEnum
CREATE TYPE "ad_count_rule" AS ENUM ('qualified', 'started');

-- CreateEnum
CREATE TYPE "ad_no_fill_behavior" AS ENUM ('continue', 'fallback_then_continue');

-- CreateEnum
CREATE TYPE "ad_return_behavior" AS ENUM ('new_cycle', 'keep_cycle');

-- CreateEnum
CREATE TYPE "ad_failure_behavior" AS ENUM ('retry_next_transition', 'reset');

-- CreateEnum
CREATE TYPE "ad_break_status" AS ENUM ('pending', 'completed', 'skipped', 'no_fill', 'error', 'timeout', 'blocked', 'expired');

-- CreateEnum
CREATE TYPE "ad_event_type" AS ENUM ('request', 'filled', 'impression', 'start', 'complete', 'skip', 'click', 'no_fill', 'error', 'timeout', 'blocked');

-- CreateEnum
CREATE TYPE "report_source" AS ENUM ('api', 'csv', 'manual');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" CITEXT NOT NULL,
    "password_hash" TEXT,
    "display_name" VARCHAR(60) NOT NULL,
    "avatar_asset_id" UUID,
    "status" "user_status" NOT NULL DEFAULT 'pending_verification',
    "email_verified_at" TIMESTAMPTZ(6),
    "last_login_at" TIMESTAMPTZ(6),
    "failed_login_count" SMALLINT NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "locale" VARCHAR(10) NOT NULL DEFAULT 'es',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" SMALLSERIAL NOT NULL,
    "key" VARCHAR(50) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" SMALLSERIAL NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "module" VARCHAR(40) NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" SMALLINT NOT NULL,
    "permission_id" SMALLINT NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" SMALLINT NOT NULL,
    "granted_by" UUID,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "kind" "session_kind" NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "idle_expires_at" TIMESTAMPTZ(6),
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" INET,
    "user_agent" TEXT,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "auth_token_purpose" NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_user_id" UUID,
    "actor_session_id" UUID,
    "action" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" TEXT,
    "before" JSONB,
    "after" JSONB,
    "ip" INET,
    "user_agent" TEXT,
    "request_id" VARCHAR(64),

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dramas" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "original_title" VARCHAR(200),
    "synopsis" VARCHAR(600) NOT NULL,
    "description" TEXT,
    "country_code" CHAR(2),
    "release_year" SMALLINT,
    "orientation" "video_orientation" NOT NULL DEFAULT 'vertical',
    "maturity" "maturity_rating" NOT NULL DEFAULT 'all',
    "rights_holder" VARCHAR(200),
    "license_reference" VARCHAR(120),
    "license_expires_at" DATE,
    "status" "content_status" NOT NULL DEFAULT 'draft',
    "published_at" TIMESTAMPTZ(6),
    "archived_at" TIMESTAMPTZ(6),
    "published_episode_count" INTEGER NOT NULL DEFAULT 0,
    "search_vector" tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('spanish'::regconfig, f_unaccent(coalesce(title, ''))), 'A') ||
        setweight(to_tsvector('spanish'::regconfig, f_unaccent(coalesce(original_title, ''))), 'B') ||
        setweight(to_tsvector('spanish'::regconfig, f_unaccent(coalesce(synopsis, ''))), 'C')
    ) STORED,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "dramas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drama_slug_history" (
    "old_slug" VARCHAR(160) NOT NULL,
    "drama_id" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "drama_slug_history_pkey" PRIMARY KEY ("old_slug")
);

-- CreateTable
CREATE TABLE "genres" (
    "id" SMALLSERIAL NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" TEXT,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "genres_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" SMALLSERIAL NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" TEXT,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drama_genres" (
    "drama_id" UUID NOT NULL,
    "genre_id" SMALLINT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "drama_genres_pkey" PRIMARY KEY ("drama_id","genre_id")
);

-- CreateTable
CREATE TABLE "drama_categories" (
    "drama_id" UUID NOT NULL,
    "category_id" SMALLINT NOT NULL,

    CONSTRAINT "drama_categories_pkey" PRIMARY KEY ("drama_id","category_id")
);

-- CreateTable
CREATE TABLE "drama_images" (
    "id" UUID NOT NULL,
    "drama_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "kind" "image_kind" NOT NULL,
    "position" SMALLINT NOT NULL DEFAULT 0,
    "alt_text" VARCHAR(200),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "drama_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seasons" (
    "id" UUID NOT NULL,
    "drama_id" UUID NOT NULL,
    "season_number" SMALLINT NOT NULL,
    "sort_order" SMALLINT NOT NULL,
    "title" VARCHAR(200),
    "synopsis" TEXT,
    "status" "content_status" NOT NULL DEFAULT 'draft',
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "seasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "episodes" (
    "id" UUID NOT NULL,
    "season_id" UUID NOT NULL,
    "drama_id" UUID NOT NULL,
    "episode_number" SMALLINT NOT NULL,
    "title" VARCHAR(200),
    "synopsis" TEXT,
    "duration_seconds" INTEGER,
    "thumbnail_asset_id" UUID,
    "status" "content_status" NOT NULL DEFAULT 'draft',
    "published_at" TIMESTAMPTZ(6),
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "episodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "featured_items" (
    "id" UUID NOT NULL,
    "placement" VARCHAR(40) NOT NULL,
    "drama_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMPTZ(6),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "featured_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storage_providers" (
    "id" SMALLSERIAL NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "kind" VARCHAR(30) NOT NULL,
    "endpoint" VARCHAR(300) NOT NULL,
    "region" VARCHAR(40),
    "bucket" VARCHAR(100) NOT NULL,
    "public_base_url" VARCHAR(300) NOT NULL,
    "url_signing" VARCHAR(30) NOT NULL DEFAULT 'none',
    "credentials_ref" VARCHAR(100) NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "storage_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "kind" "media_kind" NOT NULL,
    "status" "media_status" NOT NULL DEFAULT 'pending_upload',
    "original_filename" VARCHAR(255),
    "width" INTEGER,
    "height" INTEGER,
    "duration_seconds" DECIMAL(10,3),
    "error_message" TEXT,
    "uploaded_by" UUID,
    "ready_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_files" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "storage_provider_id" SMALLINT NOT NULL,
    "role" "media_file_role" NOT NULL,
    "object_key" VARCHAR(500) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "format" VARCHAR(20) NOT NULL,
    "size_bytes" BIGINT,
    "checksum_sha256" CHAR(64),
    "width" INTEGER,
    "height" INTEGER,
    "bitrate_kbps" INTEGER,
    "codec" VARCHAR(30),
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_processing_jobs" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "job_type" "processing_job_type" NOT NULL,
    "status" "job_status" NOT NULL DEFAULT 'queued',
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "progress" SMALLINT,
    "queue_job_id" VARCHAR(100),
    "error_message" TEXT,
    "requested_by" UUID,
    "queued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "video_processing_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_sources" (
    "id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "source_type" "video_source_type" NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "source_url" VARCHAR(2048),
    "media_file_id" UUID,
    "format" "video_format" NOT NULL,
    "quality" VARCHAR(10) NOT NULL DEFAULT 'auto',
    "label" VARCHAR(40),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "priority" SMALLINT NOT NULL,
    "last_checked_at" TIMESTAMPTZ(6),
    "last_error_at" TIMESTAMPTZ(6),
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "video_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "favorites" (
    "user_id" UUID NOT NULL,
    "drama_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favorites_pkey" PRIMARY KEY ("user_id","drama_id")
);

-- CreateTable
CREATE TABLE "watch_history" (
    "user_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "drama_id" UUID NOT NULL,
    "position_seconds" INTEGER NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "watch_count" INTEGER NOT NULL DEFAULT 1,
    "first_watched_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_watched_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "watch_history_pkey" PRIMARY KEY ("user_id","episode_id")
);

-- CreateTable
CREATE TABLE "playback_sessions" (
    "id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "episode_id" UUID NOT NULL,
    "drama_id" UUID NOT NULL,
    "source_id" UUID,
    "user_id" UUID,
    "viewer_key" UUID NOT NULL,
    "platform" "client_platform" NOT NULL,
    "country_code" CHAR(2),
    "start_position_seconds" INTEGER NOT NULL DEFAULT 0,
    "max_position_seconds" INTEGER NOT NULL DEFAULT 0,
    "watched_seconds" INTEGER NOT NULL DEFAULT 0,
    "episode_duration_seconds" INTEGER NOT NULL,
    "qualified" BOOLEAN NOT NULL DEFAULT false,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "is_repeat" BOOLEAN NOT NULL DEFAULT false,
    "ad_break_id" UUID,
    "last_heartbeat_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(6),
    "aggregated_at" TIMESTAMPTZ(6),

    CONSTRAINT "playback_sessions_pkey" PRIMARY KEY ("id","started_at")
) PARTITION BY RANGE ("started_at");

-- CreateTable
CREATE TABLE "playback_events" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "session_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "source_id" UUID,
    "event_type" "playback_event_type" NOT NULL,
    "position_seconds" INTEGER,
    "error_code" VARCHAR(60),
    "detail" JSONB,

    CONSTRAINT "playback_events_pkey" PRIMARY KEY ("id","occurred_at")
) PARTITION BY RANGE ("occurred_at");

-- CreateTable
CREATE TABLE "viewer_daily_activity" (
    "day" DATE NOT NULL,
    "viewer_key" UUID NOT NULL,
    "user_id" UUID,
    "views" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "viewer_daily_activity_pkey" PRIMARY KEY ("day","viewer_key")
) PARTITION BY RANGE ("day");

-- CreateTable
CREATE TABLE "daily_statistics" (
    "day" DATE NOT NULL,
    "episode_id" UUID NOT NULL,
    "drama_id" UUID NOT NULL,
    "starts" INTEGER NOT NULL DEFAULT 0,
    "qualified_views" INTEGER NOT NULL DEFAULT 0,
    "registered_views" INTEGER NOT NULL DEFAULT 0,
    "guest_views" INTEGER NOT NULL DEFAULT 0,
    "repeat_views" INTEGER NOT NULL DEFAULT 0,
    "unique_viewers" INTEGER NOT NULL DEFAULT 0,
    "completions" INTEGER NOT NULL DEFAULT 0,
    "watched_seconds" BIGINT NOT NULL DEFAULT 0,
    "source_errors" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "daily_statistics_pkey" PRIMARY KEY ("day","episode_id")
);

-- CreateTable
CREATE TABLE "daily_drama_statistics" (
    "day" DATE NOT NULL,
    "drama_id" UUID NOT NULL,
    "starts" INTEGER NOT NULL DEFAULT 0,
    "qualified_views" INTEGER NOT NULL DEFAULT 0,
    "registered_views" INTEGER NOT NULL DEFAULT 0,
    "guest_views" INTEGER NOT NULL DEFAULT 0,
    "repeat_views" INTEGER NOT NULL DEFAULT 0,
    "unique_viewers" INTEGER NOT NULL DEFAULT 0,
    "completions" INTEGER NOT NULL DEFAULT 0,
    "watched_seconds" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "daily_drama_statistics_pkey" PRIMARY KEY ("day","drama_id")
);

-- CreateTable
CREATE TABLE "daily_platform_statistics" (
    "day" DATE NOT NULL,
    "active_viewers" INTEGER NOT NULL DEFAULT 0,
    "active_users" INTEGER NOT NULL DEFAULT 0,
    "new_users" INTEGER NOT NULL DEFAULT 0,
    "qualified_views" INTEGER NOT NULL DEFAULT 0,
    "guest_views" INTEGER NOT NULL DEFAULT 0,
    "completions" INTEGER NOT NULL DEFAULT 0,
    "watched_seconds" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "daily_platform_statistics_pkey" PRIMARY KEY ("day")
);

-- CreateTable
CREATE TABLE "period_platform_statistics" (
    "period" "stats_period" NOT NULL,
    "period_start" DATE NOT NULL,
    "active_viewers" INTEGER NOT NULL DEFAULT 0,
    "active_users" INTEGER NOT NULL DEFAULT 0,
    "qualified_views" INTEGER NOT NULL DEFAULT 0,
    "watched_seconds" BIGINT NOT NULL DEFAULT 0,
    "completions" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "period_platform_statistics_pkey" PRIMARY KEY ("period","period_start")
);

-- CreateTable
CREATE TABLE "ad_providers" (
    "id" SMALLSERIAL NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "status" "ad_provider_status" NOT NULL DEFAULT 'draft',
    "public_config" JSONB NOT NULL DEFAULT '{}',
    "credentials_ref" VARCHAR(100),
    "supports_reporting_api" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ad_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_units" (
    "id" UUID NOT NULL,
    "provider_id" SMALLINT NOT NULL,
    "key" VARCHAR(60) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "format" "ad_format" NOT NULL,
    "platform" "client_platform" NOT NULL,
    "unit_ref" VARCHAR(2048) NOT NULL,
    "sizes" JSONB,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ad_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_placements" (
    "id" SMALLSERIAL NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "kind" "ad_placement_kind" NOT NULL,
    "allowed_formats" "ad_format"[],
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ad_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_placement_units" (
    "placement_id" SMALLINT NOT NULL,
    "ad_unit_id" UUID NOT NULL,
    "priority" SMALLINT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ad_placement_units_pkey" PRIMARY KEY ("placement_id","ad_unit_id")
);

-- CreateTable
CREATE TABLE "ad_settings" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "ads_enabled" BOOLEAN NOT NULL DEFAULT false,
    "episodes_per_break" SMALLINT NOT NULL DEFAULT 3,
    "count_rule" "ad_count_rule" NOT NULL DEFAULT 'qualified',
    "session_idle_minutes" SMALLINT NOT NULL DEFAULT 30,
    "return_behavior" "ad_return_behavior" NOT NULL DEFAULT 'new_cycle',
    "persistent_ttl_hours" SMALLINT NOT NULL DEFAULT 24,
    "on_failure" "ad_failure_behavior" NOT NULL DEFAULT 'retry_next_transition',
    "max_attempts_per_cycle" SMALLINT NOT NULL DEFAULT 2,
    "min_seconds_between_breaks" INTEGER NOT NULL DEFAULT 300,
    "break_timeout_seconds" SMALLINT NOT NULL DEFAULT 8,
    "no_fill_behavior" "ad_no_fill_behavior" NOT NULL DEFAULT 'continue',
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ad_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_breaks" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "viewer_key" UUID NOT NULL,
    "user_id" UUID,
    "ad_session_id" UUID NOT NULL,
    "platform" "client_platform" NOT NULL,
    "placement_id" SMALLINT NOT NULL,
    "trigger_episode_id" UUID NOT NULL,
    "drama_id" UUID NOT NULL,
    "counter_value" SMALLINT NOT NULL,
    "attempt_number" SMALLINT NOT NULL DEFAULT 1,
    "status" "ad_break_status" NOT NULL DEFAULT 'pending',
    "served_unit_id" UUID,
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "ad_breaks_pkey" PRIMARY KEY ("id","created_at")
) PARTITION BY RANGE ("created_at");

-- CreateTable
CREATE TABLE "ad_events" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ad_break_id" UUID,
    "placement_id" SMALLINT NOT NULL,
    "ad_unit_id" UUID,
    "provider_id" SMALLINT,
    "platform" "client_platform" NOT NULL,
    "event_type" "ad_event_type" NOT NULL,
    "viewer_key" UUID NOT NULL,
    "user_id" UUID,
    "page_type" VARCHAR(30),
    "error_code" VARCHAR(60),

    CONSTRAINT "ad_events_pkey" PRIMARY KEY ("id","occurred_at")
) PARTITION BY RANGE ("occurred_at");

-- CreateTable
CREATE TABLE "daily_ad_statistics" (
    "day" DATE NOT NULL,
    "provider_id" SMALLINT NOT NULL,
    "placement_id" SMALLINT NOT NULL,
    "ad_unit_id" UUID NOT NULL,
    "platform" "client_platform" NOT NULL,
    "breaks_issued" INTEGER NOT NULL DEFAULT 0,
    "breaks_completed" INTEGER NOT NULL DEFAULT 0,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "fills" INTEGER NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "starts" INTEGER NOT NULL DEFAULT 0,
    "completions" INTEGER NOT NULL DEFAULT 0,
    "skips" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "no_fills" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "timeouts" INTEGER NOT NULL DEFAULT 0,
    "blocked" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "daily_ad_statistics_pkey" PRIMARY KEY ("day","provider_id","placement_id","ad_unit_id","platform")
);

-- CreateTable
CREATE TABLE "ad_report_imports" (
    "id" UUID NOT NULL,
    "provider_id" SMALLINT NOT NULL,
    "source" "report_source" NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "status" "job_status" NOT NULL DEFAULT 'queued',
    "rows_imported" INTEGER,
    "error_message" TEXT,
    "file_asset_id" UUID,
    "started_by" UUID,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "ad_report_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_provider_reports" (
    "id" UUID NOT NULL,
    "provider_id" SMALLINT NOT NULL,
    "day" DATE NOT NULL,
    "external_unit_key" VARCHAR(200) NOT NULL,
    "ad_unit_id" UUID,
    "impressions" BIGINT NOT NULL DEFAULT 0,
    "clicks" BIGINT NOT NULL DEFAULT 0,
    "revenue" DECIMAL(14,6) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL,
    "import_id" UUID NOT NULL,
    "raw" JSONB,

    CONSTRAINT "ad_provider_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" VARCHAR(100) NOT NULL,
    "value" JSONB NOT NULL,
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_status_created_at_idx" ON "users"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_revoked_at_idx" ON "sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "auth_tokens_token_hash_key" ON "auth_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "auth_tokens_user_id_purpose_idx" ON "auth_tokens"("user_id", "purpose");

-- CreateIndex
CREATE INDEX "admin_audit_logs_entity_type_entity_id_occurred_at_idx" ON "admin_audit_logs"("entity_type", "entity_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_actor_user_id_occurred_at_idx" ON "admin_audit_logs"("actor_user_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_occurred_at_idx" ON "admin_audit_logs" USING BRIN ("occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "dramas_slug_key" ON "dramas"("slug");

-- CreateIndex
CREATE INDEX "dramas_search_idx" ON "dramas" USING GIN ("search_vector");

-- CreateIndex
CREATE INDEX "dramas_recent_idx" ON "dramas"("published_at" DESC) WHERE (status = 'published');

-- CreateIndex
CREATE INDEX "dramas_status_updated_at_idx" ON "dramas"("status", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "dramas_license_expiry_idx" ON "dramas"("license_expires_at") WHERE (status = 'published');

-- CreateIndex
CREATE INDEX "drama_slug_history_drama_id_idx" ON "drama_slug_history"("drama_id");

-- CreateIndex
CREATE UNIQUE INDEX "genres_slug_key" ON "genres"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "drama_genres_genre_id_drama_id_idx" ON "drama_genres"("genre_id", "drama_id");

-- CreateIndex
CREATE UNIQUE INDEX "drama_genres_one_primary_uq" ON "drama_genres"("drama_id") WHERE (is_primary);

-- CreateIndex
CREATE INDEX "drama_categories_category_id_drama_id_idx" ON "drama_categories"("category_id", "drama_id");

-- CreateIndex
CREATE INDEX "drama_images_drama_id_kind_position_idx" ON "drama_images"("drama_id", "kind", "position");

-- CreateIndex
CREATE INDEX "drama_images_asset_id_idx" ON "drama_images"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "drama_images_drama_id_asset_id_key" ON "drama_images"("drama_id", "asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "drama_images_one_poster_uq" ON "drama_images"("drama_id") WHERE (kind = 'poster');

-- CreateIndex
CREATE UNIQUE INDEX "drama_images_one_backdrop_uq" ON "drama_images"("drama_id") WHERE (kind = 'backdrop');

-- CreateIndex
CREATE UNIQUE INDEX "seasons_drama_id_season_number_key" ON "seasons"("drama_id", "season_number");

-- CreateIndex
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_sort_uq" UNIQUE ("drama_id", "sort_order")
    DEFERRABLE INITIALLY DEFERRED;

-- CreateIndex
CREATE UNIQUE INDEX "seasons_id_drama_uq" ON "seasons"("id", "drama_id");

-- CreateIndex
CREATE INDEX "episodes_drama_id_status_idx" ON "episodes"("drama_id", "status");

-- CreateIndex
CREATE INDEX "episodes_published_idx" ON "episodes"("season_id", "episode_number") WHERE (status = 'published');

-- CreateIndex
CREATE UNIQUE INDEX "episodes_season_id_episode_number_key" ON "episodes"("season_id", "episode_number");

-- CreateIndex
CREATE INDEX "featured_items_placement_position_idx" ON "featured_items"("placement", "position");

-- CreateIndex
CREATE UNIQUE INDEX "featured_items_placement_drama_id_key" ON "featured_items"("placement", "drama_id");

-- CreateIndex
CREATE UNIQUE INDEX "storage_providers_key_key" ON "storage_providers"("key");

-- CreateIndex
CREATE UNIQUE INDEX "storage_providers_one_default_uq" ON "storage_providers"("is_default") WHERE (is_default);

-- CreateIndex
CREATE INDEX "media_assets_status_created_at_idx" ON "media_assets"("status", "created_at");

-- CreateIndex
CREATE INDEX "media_assets_kind_created_at_idx" ON "media_assets"("kind", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "media_files_storage_provider_id_object_key_key" ON "media_files"("storage_provider_id", "object_key");

-- CreateIndex
CREATE UNIQUE INDEX "media_files_one_original_uq" ON "media_files"("asset_id") WHERE (role = 'original');

-- CreateIndex
CREATE UNIQUE INDEX "media_files_one_hls_master_uq" ON "media_files"("asset_id") WHERE (role = 'hls_master');

-- CreateIndex
CREATE UNIQUE INDEX "media_files_hls_variant_uq" ON "media_files"("asset_id", "height") WHERE (role = 'hls_variant');

-- CreateIndex
CREATE INDEX "video_processing_jobs_status_queued_at_idx" ON "video_processing_jobs"("status", "queued_at");

-- CreateIndex
CREATE INDEX "video_processing_jobs_asset_id_queued_at_idx" ON "video_processing_jobs"("asset_id", "queued_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "video_processing_jobs_one_active_uq" ON "video_processing_jobs"("asset_id", "job_type") WHERE (status IN ('queued', 'running'));

-- CreateIndex
CREATE INDEX "video_sources_play_idx" ON "video_sources"("episode_id", "priority") WHERE (is_active);

-- CreateIndex
CREATE INDEX "video_sources_media_file_id_idx" ON "video_sources"("media_file_id");

-- CreateIndex
ALTER TABLE "video_sources" ADD CONSTRAINT "video_sources_priority_uq" UNIQUE ("episode_id", "priority")
    DEFERRABLE INITIALLY DEFERRED;

-- CreateIndex
CREATE UNIQUE INDEX "video_sources_ext_uq" ON "video_sources"("episode_id", "source_url") WHERE (source_url IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "video_sources_own_uq" ON "video_sources"("episode_id", "media_file_id") WHERE (media_file_id IS NOT NULL);

-- CreateIndex
CREATE INDEX "favorites_user_id_created_at_idx" ON "favorites"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "favorites_drama_id_idx" ON "favorites"("drama_id");

-- CreateIndex
CREATE INDEX "watch_history_user_id_last_watched_at_idx" ON "watch_history"("user_id", "last_watched_at" DESC);

-- CreateIndex
CREATE INDEX "watch_history_user_id_drama_id_last_watched_at_idx" ON "watch_history"("user_id", "drama_id", "last_watched_at" DESC);

-- CreateIndex
CREATE INDEX "watch_history_episode_id_idx" ON "watch_history"("episode_id");

-- CreateIndex
CREATE INDEX "watch_history_drama_id_idx" ON "watch_history"("drama_id");

-- CreateIndex
CREATE INDEX "playback_sessions_started_at_idx" ON "playback_sessions" USING BRIN ("started_at");

-- CreateIndex
CREATE INDEX "playback_sessions_episode_id_started_at_idx" ON "playback_sessions"("episode_id", "started_at");

-- CreateIndex
CREATE INDEX "playback_sessions_viewer_key_episode_id_started_at_idx" ON "playback_sessions"("viewer_key", "episode_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "playback_sessions_pending_agg_idx" ON "playback_sessions"("aggregated_at") WHERE (aggregated_at IS NULL);

-- CreateIndex
CREATE INDEX "playback_events_session_id_idx" ON "playback_events"("session_id");

-- CreateIndex
CREATE INDEX "playback_events_occurred_at_idx" ON "playback_events" USING BRIN ("occurred_at");

-- CreateIndex
CREATE INDEX "playback_events_source_errors_idx" ON "playback_events"("source_id", "occurred_at") WHERE (event_type = 'source_error');

-- CreateIndex
CREATE INDEX "daily_statistics_drama_id_day_idx" ON "daily_statistics"("drama_id", "day");

-- CreateIndex
CREATE INDEX "daily_drama_statistics_day_qualified_views_idx" ON "daily_drama_statistics"("day", "qualified_views" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "ad_providers_key_key" ON "ad_providers"("key");

-- CreateIndex
CREATE UNIQUE INDEX "ad_units_key_key" ON "ad_units"("key");

-- CreateIndex
CREATE INDEX "ad_units_provider_id_is_active_idx" ON "ad_units"("provider_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "ad_placements_key_key" ON "ad_placements"("key");

-- CreateIndex
CREATE INDEX "ad_placement_units_ad_unit_id_idx" ON "ad_placement_units"("ad_unit_id");

-- CreateIndex
ALTER TABLE "ad_placement_units" ADD CONSTRAINT "ad_placement_units_priority_uq" UNIQUE ("placement_id", "priority")
    DEFERRABLE INITIALLY DEFERRED;

-- CreateIndex
CREATE INDEX "ad_breaks_pending_idx" ON "ad_breaks"("viewer_key", "created_at" DESC) WHERE (status = 'pending');

-- CreateIndex
CREATE INDEX "ad_breaks_created_at_idx" ON "ad_breaks" USING BRIN ("created_at");

-- CreateIndex
CREATE INDEX "ad_events_occurred_at_idx" ON "ad_events" USING BRIN ("occurred_at");

-- CreateIndex
CREATE INDEX "ad_events_provider_id_event_type_occurred_at_idx" ON "ad_events"("provider_id", "event_type", "occurred_at");

-- CreateIndex
CREATE INDEX "ad_events_ad_break_id_idx" ON "ad_events"("ad_break_id");

-- CreateIndex
CREATE INDEX "daily_ad_statistics_provider_id_day_idx" ON "daily_ad_statistics"("provider_id", "day");

-- CreateIndex
CREATE INDEX "ad_report_imports_provider_id_started_at_idx" ON "ad_report_imports"("provider_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "ad_provider_reports_ad_unit_id_idx" ON "ad_provider_reports"("ad_unit_id");

-- CreateIndex
CREATE INDEX "ad_provider_reports_import_id_idx" ON "ad_provider_reports"("import_id");

-- CreateIndex
CREATE UNIQUE INDEX "ad_provider_reports_provider_id_day_external_unit_key_key" ON "ad_provider_reports"("provider_id", "day", "external_unit_key");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_avatar_asset_id_fkey" FOREIGN KEY ("avatar_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dramas" ADD CONSTRAINT "dramas_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dramas" ADD CONSTRAINT "dramas_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drama_slug_history" ADD CONSTRAINT "drama_slug_history_drama_id_fkey" FOREIGN KEY ("drama_id") REFERENCES "dramas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drama_genres" ADD CONSTRAINT "drama_genres_drama_id_fkey" FOREIGN KEY ("drama_id") REFERENCES "dramas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drama_genres" ADD CONSTRAINT "drama_genres_genre_id_fkey" FOREIGN KEY ("genre_id") REFERENCES "genres"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drama_categories" ADD CONSTRAINT "drama_categories_drama_id_fkey" FOREIGN KEY ("drama_id") REFERENCES "dramas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drama_categories" ADD CONSTRAINT "drama_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drama_images" ADD CONSTRAINT "drama_images_drama_id_fkey" FOREIGN KEY ("drama_id") REFERENCES "dramas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drama_images" ADD CONSTRAINT "drama_images_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_drama_id_fkey" FOREIGN KEY ("drama_id") REFERENCES "dramas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_season_drama_fkey" FOREIGN KEY ("season_id", "drama_id") REFERENCES "seasons"("id", "drama_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_thumbnail_asset_id_fkey" FOREIGN KEY ("thumbnail_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "featured_items" ADD CONSTRAINT "featured_items_drama_id_fkey" FOREIGN KEY ("drama_id") REFERENCES "dramas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "featured_items" ADD CONSTRAINT "featured_items_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_files" ADD CONSTRAINT "media_files_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_files" ADD CONSTRAINT "media_files_storage_provider_id_fkey" FOREIGN KEY ("storage_provider_id") REFERENCES "storage_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_processing_jobs" ADD CONSTRAINT "video_processing_jobs_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_processing_jobs" ADD CONSTRAINT "video_processing_jobs_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_sources" ADD CONSTRAINT "video_sources_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_sources" ADD CONSTRAINT "video_sources_media_file_id_fkey" FOREIGN KEY ("media_file_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_sources" ADD CONSTRAINT "video_sources_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_sources" ADD CONSTRAINT "video_sources_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_drama_id_fkey" FOREIGN KEY ("drama_id") REFERENCES "dramas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_history" ADD CONSTRAINT "watch_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_history" ADD CONSTRAINT "watch_history_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_history" ADD CONSTRAINT "watch_history_drama_id_fkey" FOREIGN KEY ("drama_id") REFERENCES "dramas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_units" ADD CONSTRAINT "ad_units_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ad_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_placement_units" ADD CONSTRAINT "ad_placement_units_placement_id_fkey" FOREIGN KEY ("placement_id") REFERENCES "ad_placements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_placement_units" ADD CONSTRAINT "ad_placement_units_ad_unit_id_fkey" FOREIGN KEY ("ad_unit_id") REFERENCES "ad_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_settings" ADD CONSTRAINT "ad_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_report_imports" ADD CONSTRAINT "ad_report_imports_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ad_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_report_imports" ADD CONSTRAINT "ad_report_imports_file_asset_id_fkey" FOREIGN KEY ("file_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_report_imports" ADD CONSTRAINT "ad_report_imports_started_by_fkey" FOREIGN KEY ("started_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_provider_reports" ADD CONSTRAINT "ad_provider_reports_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ad_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_provider_reports" ADD CONSTRAINT "ad_provider_reports_ad_unit_id_fkey" FOREIGN KEY ("ad_unit_id") REFERENCES "ad_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_provider_reports" ADD CONSTRAINT "ad_provider_reports_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "ad_report_imports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settings" ADD CONSTRAINT "settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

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
