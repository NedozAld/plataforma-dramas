# 3. Diseño de la base de datos (PostgreSQL), versión 2

> Cambios respecto a la versión 1:
> - Fuentes de vídeo híbridas (`video_sources`).
> - Separación entre archivo lógico (`media_assets`) y archivos físicos (`media_files`).
> - `storage_providers` y `video_processing_jobs`.
> - `playback_events`.
> - Módulo publicitario completo.
> - Campos de derechos de licencia en `dramas`.
> - Renombrados: `watch_progress` → `watch_history`, `audit_logs` → `admin_audit_logs`, `stats_*` → `daily_*statistics`.

## 3.1 Decisiones generales

| Tema | Decisión | Motivo |
|------|----------|--------|
| Versión | PostgreSQL 18 | Trae `uuidv7()` nativo y buen particionado. Si el proveedor solo ofrece la 16/17, Prisma genera los UUIDv7 (`@default(uuid(7))`) |
| Claves primarias | **UUIDv7** en entidades expuestas por la API; `smallint` identity en catálogos pequeños (roles, permisos, géneros, categorías, proveedores, ubicaciones); `bigint` identity en `admin_audit_logs` | UUIDv7 no revela volumen en las URLs y, al ser ordenado en el tiempo, no fragmenta los índices |
| Nombres | Tablas y columnas en `snake_case`, en inglés; modelos Prisma en `PascalCase` con `@@map` | Convención estándar en SQL y Prisma |
| Fechas | `timestamptz` en UTC | Varios husos horarios |
| Enumerados | `enum` de PostgreSQL gestionados por Prisma | Integridad en listas cerradas sin tablas extra |
| Borrado | Contenido archivado, no borrado; usuarios anonimizados; eventos purgados por partición | Conserva historial y estadísticas |
| Extensiones | `citext`, `pg_trgm`, `unaccent` | Incluidas en PostgreSQL |
| Desnormalización controlada | `dramas.published_episode_count` y `episodes.drama_id` (protegido por una FK compuesta) | Evitan `COUNT`/`JOIN` en los listados del catálogo |
| Secretos | **Nunca** en la base de datos. Las tablas guardan solo el *nombre* de la variable de entorno (`credentials_ref`) | Una copia filtrada de la BD no expone credenciales |

## 3.2 Qué va en PostgreSQL y qué fuera

| En PostgreSQL | Fuera |
|---------------|-------|
| Usuarios, roles, permisos, sesiones (solo hash del token), auditoría | Vídeos e imágenes propios → almacenamiento de objetos + CDN |
| Catálogo, temporadas y capítulos, con sus **referencias** a archivos y fuentes | Vídeos externos → en el servicio externo autorizado (solo se guarda su URL) |
| Metadatos de archivos, trabajos de procesamiento, fuentes de vídeo | Credenciales de almacenamiento y de proveedores publicitarios → variables de entorno o gestor de secretos |
| Favoritos e historial | *Heartbeats* de reproducción y **contador de anuncios** por espectador → Redis |
| Sesiones y eventos de reproducción relevantes, agregados diarios | Caché, límites de peticiones y colas → Redis |
| Configuración publicitaria, pausas emitidas, eventos publicitarios, agregados y métricas oficiales importadas | Consentimiento del usuario → la propia CMP (cookie TCF), no se duplica |

## 3.3 Modelo entidad-relación

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : tiene
  ROLES ||--o{ USER_ROLES : asignado
  ROLES ||--o{ ROLE_PERMISSIONS : concede
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : incluido
  USERS ||--o{ SESSIONS : abre
  USERS ||--o{ AUTH_TOKENS : recibe
  USERS ||--o{ ADMIN_AUDIT_LOGS : realiza

  DRAMAS ||--o{ SEASONS : contiene
  SEASONS ||--o{ EPISODES : contiene
  DRAMAS ||--o{ DRAMA_GENRES : ""
  GENRES ||--o{ DRAMA_GENRES : ""
  DRAMAS ||--o{ DRAMA_CATEGORIES : ""
  CATEGORIES ||--o{ DRAMA_CATEGORIES : ""
  DRAMAS ||--o{ DRAMA_IMAGES : muestra
  DRAMAS ||--o{ FEATURED_ITEMS : destacado
  DRAMAS ||--o{ DRAMA_SLUG_HISTORY : redirige

  MEDIA_ASSETS ||--o{ MEDIA_FILES : "se materializa en"
  STORAGE_PROVIDERS ||--o{ MEDIA_FILES : aloja
  MEDIA_ASSETS ||--o{ VIDEO_PROCESSING_JOBS : procesa
  MEDIA_ASSETS ||--o{ DRAMA_IMAGES : es
  MEDIA_ASSETS |o--o{ EPISODES : miniatura
  EPISODES ||--o{ VIDEO_SOURCES : "se reproduce desde"
  MEDIA_FILES |o--o{ VIDEO_SOURCES : "fuente propia"

  USERS ||--o{ FAVORITES : marca
  DRAMAS ||--o{ FAVORITES : ""
  USERS ||--o{ WATCH_HISTORY : registra
  EPISODES ||--o{ WATCH_HISTORY : ""

  PLAYBACK_SESSIONS ||--o{ PLAYBACK_EVENTS : "agrupa (sin FK)"
  EPISODES ||--o{ DAILY_STATISTICS : agrega
  DRAMAS ||--o{ DAILY_DRAMA_STATISTICS : agrega

  AD_PROVIDERS ||--o{ AD_UNITS : ofrece
  AD_PLACEMENTS ||--o{ AD_PLACEMENT_UNITS : usa
  AD_UNITS ||--o{ AD_PLACEMENT_UNITS : asignada
  AD_PLACEMENTS ||--o{ AD_BREAKS : "pausa (sin FK)"
  AD_BREAKS ||--o{ AD_EVENTS : "genera (sin FK)"
  AD_PROVIDERS ||--o{ AD_PROVIDER_REPORTS : informa
  AD_REPORT_IMPORTS ||--o{ AD_PROVIDER_REPORTS : carga
```

Las relaciones «sin FK» corresponden a tablas de eventos particionadas de gran volumen (ver 3.10).

### Dominios

```mermaid
flowchart TB
  subgraph Seguridad
    users --- user_roles --- roles --- role_permissions --- permissions
    users --- sessions
    users --- auth_tokens
    admin_audit_logs
  end
  subgraph Contenido
    dramas --- seasons --- episodes
    dramas --- drama_genres --- genres
    dramas --- drama_categories --- categories
    dramas --- drama_images
    dramas --- featured_items
    dramas --- drama_slug_history
  end
  subgraph Multimedia
    storage_providers --- media_files --- media_assets --- video_processing_jobs
    episodes --- video_sources --- media_files
  end
  subgraph Reproducción
    playback_sessions --- playback_events
    watch_history
    favorites
    viewer_daily_activity
    daily_statistics
    daily_drama_statistics
    daily_platform_statistics
    period_platform_statistics
  end
  subgraph Publicidad
    ad_providers --- ad_units --- ad_placement_units --- ad_placements
    ad_settings
    ad_breaks --- ad_events
    daily_ad_statistics
    ad_report_imports --- ad_provider_reports
  end
  settings
```

## 3.4 Tipos enumerados

| Enum | Valores |
|------|---------|
| `user_status` | `pending_verification`, `active`, `suspended`, `deleted` |
| `session_kind` | `web`, `admin`, `mobile` |
| `auth_token_purpose` | `email_verification`, `password_reset` |
| `content_status` | `draft`, `published`, `archived` |
| `video_orientation` | `vertical`, `horizontal` |
| `maturity_rating` | `all`, `13`, `16`, `18` |
| `image_kind` | `poster`, `backdrop`, `gallery`, `promo` |
| `media_kind` | `image`, `video` |
| `media_status` | `pending_upload`, `uploaded`, `processing`, `ready`, `failed`, `deleted` |
| `media_file_role` | `original`, `hls_master`, `hls_variant`, `image_variant`, `thumbnail` |
| `processing_job_type` | `probe`, `transcode_hls`, `image_variants`, `thumbnail` |
| `job_status` | `queued`, `running`, `succeeded`, `failed`, `cancelled` |
| `video_source_type` | `external`, `own` |
| `video_format` | `hls`, `mp4`, `dash` |
| `client_platform` | `web`, `ios`, `android` |
| `playback_event_type` | `start`, `first_frame`, `pause`, `resume`, `seek`, `source_error`, `source_switch`, `complete`, `end` |
| `stats_period` | `week`, `month` |
| `ad_provider_status` | `draft`, `pending_approval`, `approved`, `suspended`, `disabled` |
| `ad_format` | `vast_preroll`, `display`, `native`, `interstitial` |
| `ad_placement_kind` | `break` (entre capítulos), `slot` (espacio en página) |
| `ad_count_rule` | `qualified`, `started` |
| `ad_no_fill_behavior` | `continue`, `fallback_then_continue` |
| `ad_return_behavior` | `new_cycle`, `keep_cycle` |
| `ad_failure_behavior` | `retry_next_transition`, `reset` |
| `ad_break_status` | `pending`, `completed`, `skipped`, `no_fill`, `error`, `timeout`, `blocked`, `expired` (sesión terminada con la pausa pendiente) |
| `ad_event_type` | `request`, `filled`, `impression`, `start`, `complete`, `skip`, `click`, `no_fill`, `error`, `timeout`, `blocked` |
| `report_source` | `api`, `csv`, `manual` |

## 3.5 Usuarios y seguridad

Todas las tablas de negocio tienen `created_at timestamptz NN default now()` y, si se editan, `updated_at timestamptz NN`. No se repiten abajo.

### `users`

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| email | citext | NN, UQ |
| password_hash | text | NN (Argon2id) |
| display_name | varchar(60) | NN |
| avatar_asset_id | uuid | FK → media_assets ON DELETE SET NULL |
| status | user_status | NN default `pending_verification` |
| email_verified_at, last_login_at | timestamptz | |
| failed_login_count | smallint | NN default 0 |
| locked_until | timestamptz | |
| locale | varchar(10) | NN default `'es'` |
| deleted_at | timestamptz | CK `(status = 'deleted') = (deleted_at IS NOT NULL)` |

Índice: `(status, created_at)`. El registro es **opcional**: los visitantes no tienen fila aquí.

### `roles`, `permissions`, `role_permissions`, `user_roles`

| Tabla | Campos |
|-------|--------|
| `roles` | `id smallint identity PK`, `key varchar(50) UQ` (`super_admin`, `content_editor`, `ads_manager`, `moderator`, `analyst`), `name`, `description`, `is_system boolean` |
| `permissions` | `id smallint identity PK`, `key varchar(80) UQ` (`recurso.acción`), `module varchar(40)`, `description` |
| `role_permissions` | PK `(role_id, permission_id)`, ambas FK ON DELETE CASCADE |
| `user_roles` | PK `(user_id, role_id)`; `user_id` FK CASCADE; `role_id` FK RESTRICT; `granted_by` FK SET NULL; `granted_at` |

Permisos iniciales:
- Contenido: `admin.access`, `drama.*`, `season.*`, `episode.*`.
- Multimedia: `media.upload`, `media.manage`, `source.manage`.
- Usuarios y acceso: `user.view`, `user.manage`, `role.manage`.
- Informes y sistema: `analytics.view`, `audit.view`, `settings.update`.
- Publicidad: `ads.view`, `ads.manage`, `ads.reports.import`.

### `sessions`

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| user_id | uuid | NN, FK → users ON DELETE CASCADE |
| token_hash | bytea | NN, UQ (SHA-256) |
| kind | session_kind | NN |
| expires_at | timestamptz | NN |
| idle_expires_at | timestamptz | (admin) |
| last_seen_at | timestamptz | NN |
| ip | inet | |
| user_agent | text | |
| revoked_at | timestamptz | |

Índices: `(user_id, revoked_at)` y `(expires_at)`.

### `auth_tokens`

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| user_id | uuid | FK CASCADE |
| purpose | auth_token_purpose | NN |
| token_hash | bytea | UQ |
| expires_at | timestamptz | NN |
| used_at | timestamptz | |

### `admin_audit_logs`: solo inserción

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | bigint identity | PK |
| occurred_at | timestamptz | NN |
| actor_user_id | uuid | FK → users ON DELETE SET NULL |
| actor_session_id | uuid | |
| action | varchar(80) | NN (`drama.publish`, `source.create`, `ads.settings.update`…) |
| entity_type | varchar(40) | NN |
| entity_id | text | |
| before, after | jsonb | |
| ip | inet | |
| user_agent | text | |
| request_id | varchar(64) | |

- Índices: `(entity_type, entity_id, occurred_at DESC)`, `(actor_user_id, occurred_at DESC)` y `BRIN(occurred_at)`.
- El rol de base de datos de la aplicación solo tiene `INSERT` y `SELECT` en esta tabla.

## 3.6 Contenido

### `dramas`

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| slug | varchar(160) | NN, UQ, CK `^[a-z0-9]+(-[a-z0-9]+)*$` |
| title | varchar(200) | NN |
| original_title | varchar(200) | |
| synopsis | varchar(600) | NN |
| description | text | |
| country_code | char(2) | CK `^[A-Z]{2}$` |
| release_year | smallint | CK `BETWEEN 1900 AND 2100` |
| orientation | video_orientation | NN default `vertical` |
| maturity | maturity_rating | NN default `all` |
| **rights_holder** | varchar(200) | titular de los derechos o licenciante |
| **license_reference** | varchar(120) | número o identificador del contrato |
| **license_expires_at** | date | al caducar, el drama se despublica automáticamente |
| status | content_status | NN default `draft` |
| published_at | timestamptz | CK `status <> 'published' OR published_at IS NOT NULL` |
| archived_at | timestamptz | |
| published_episode_count | integer | NN default 0, CK ≥ 0 |
| search_vector | tsvector | columna generada (3.12) |
| created_by, updated_by | uuid | FK → users ON DELETE SET NULL |

- CK: `status <> 'published' OR rights_holder IS NOT NULL`. No se puede publicar un drama sin titular de derechos registrado; lo exigen los proveedores publicitarios y la ley.
- Índices:
  - `(published_at DESC) WHERE status = 'published'`.
  - `GIN(search_vector)`.
  - `GIN(f_unaccent(title) gin_trgm_ops)`.
  - `(status, updated_at DESC)`.
  - `(license_expires_at) WHERE status = 'published'`, para el job de caducidad.

### `drama_slug_history`

`old_slug varchar(160) PK`, `drama_id uuid NN FK → dramas ON DELETE CASCADE`, `changed_at`. Sirve para las redirecciones 301.

### `genres`, `categories`

Mismas columnas en ambas: `id smallint identity PK`, `slug varchar(80) UQ`, `name varchar(80) NN`, `description`, `sort_order smallint`, `is_active boolean`.
- **Género**: el tipo de historia.
- **Categoría**: una clasificación editorial o de formato (Doblado, Subtitulado, Estreno…).

### `drama_genres`, `drama_categories`

- PK `(drama_id, genre_id | category_id)`. `drama_id` es FK con CASCADE; el género o la categoría, FK con RESTRICT.
- `drama_genres.is_primary boolean`, con único parcial `(drama_id) WHERE is_primary`.
- Índices inversos: `(genre_id, drama_id)` y `(category_id, drama_id)`.

### `drama_images`

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| drama_id | uuid | FK → dramas CASCADE |
| asset_id | uuid | FK → media_assets RESTRICT |
| kind | image_kind | NN |
| position | smallint | NN |
| alt_text | varchar(200) | |

Restricciones: `UQ(drama_id, asset_id)` y únicos parciales `(drama_id) WHERE kind = 'poster'` y `(drama_id) WHERE kind = 'backdrop'`.

### `seasons`

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| drama_id | uuid | FK → dramas CASCADE |
| season_number | smallint | NN, CK > 0 |
| sort_order | smallint | NN |
| title | varchar(200) | |
| synopsis | text | |
| status | content_status | NN |
| published_at | timestamptz | misma CK que en dramas |

Restricciones: `UQ(drama_id, season_number)`, `UQ(drama_id, sort_order) DEFERRABLE INITIALLY DEFERRED` (para reordenar en una transacción) y `UQ(id, drama_id)`, que necesita la FK compuesta de `episodes`.

### `episodes`

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| season_id | uuid | NN |
| drama_id | uuid | NN |
| episode_number | smallint | NN, CK > 0 |
| title | varchar(200) | |
| synopsis | text | |
| duration_seconds | integer | CK > 0. En fuentes propias lo rellena el worker; en externas, el administrador. Obligatorio para publicar |
| thumbnail_asset_id | uuid | FK → media_assets ON DELETE SET NULL |
| status | content_status | NN |
| published_at | timestamptz | misma CK |
| created_by, updated_by | uuid | FK → users SET NULL |

- **FK compuesta** `(season_id, drama_id) → seasons(id, drama_id) ON DELETE RESTRICT`.
- `UQ(season_id, episode_number)`.
- Índices: `(drama_id, status)` y `(season_id, episode_number) WHERE status = 'published'`.
- El vídeo ya **no** está en esta tabla: un capítulo tiene **una o varias** filas en `video_sources`.

### `featured_items`

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| placement | varchar(40) | NN |
| drama_id | uuid | FK CASCADE |
| position | smallint | NN |
| starts_at, ends_at | timestamptz | CK `ends_at IS NULL OR ends_at > starts_at` |
| created_by | uuid | |

Restricción: `UQ(placement, drama_id)`.

## 3.7 Multimedia

### `storage_providers`: dónde se alojan los archivos propios

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | smallint identity | PK |
| key | varchar(40) | NN, UQ (`r2-main`, `minio-local`) |
| kind | varchar(30) | NN (`s3_compatible`; el código valida los valores conocidos) |
| endpoint | varchar(300) | NN |
| region | varchar(40) | |
| bucket | varchar(100) | NN |
| public_base_url | varchar(300) | NN (URL base del CDN) |
| url_signing | varchar(30) | NN (`none`, `cdn_signed_url`, `cdn_token`) |
| credentials_ref | varchar(100) | NN, CK `^[A-Z][A-Z0-9_]*$`: **nombre** del prefijo de las variables de entorno, nunca el valor |
| is_default | boolean | NN; único parcial `WHERE is_default`: solo hay un proveedor por defecto |
| is_active | boolean | NN |

Por qué es una tabla: permite migrar de proveedor (o tener uno local y otro en producción) sin perder la referencia de los archivos que ya están en el anterior.

### `media_assets`: el archivo **lógico** («póster de X», «vídeo del capítulo 3»)

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| kind | media_kind | NN |
| status | media_status | NN default `pending_upload` |
| original_filename | varchar(255) | |
| width, height | integer | del original |
| duration_seconds | numeric(10,3) | vídeo |
| error_message | text | |
| uploaded_by | uuid | FK → users SET NULL |
| ready_at, deleted_at | timestamptz | |

Índices: `(status, created_at)` y `(kind, created_at DESC)`.

### `media_files`: cada archivo **físico** en el almacenamiento

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| asset_id | uuid | NN, FK → media_assets ON DELETE CASCADE |
| storage_provider_id | smallint | NN, FK → storage_providers RESTRICT |
| role | media_file_role | NN |
| object_key | varchar(500) | NN |
| mime_type | varchar(100) | NN |
| format | varchar(20) | NN (`mp4`, `m3u8`, `webp`…) |
| size_bytes | bigint | CK ≥ 0 |
| checksum_sha256 | char(64) | |
| width, height | integer | |
| bitrate_kbps | integer | (variantes HLS) |
| codec | varchar(30) | |
| is_public | boolean | NN (imágenes procesadas: sí; originales: no) |

Restricciones:
- `UQ(storage_provider_id, object_key)`.
- Único parcial `(asset_id) WHERE role = 'original'`.
- Único parcial `(asset_id) WHERE role = 'hls_master'`.
- Único parcial `(asset_id, height) WHERE role = 'hls_variant'`.

Así, un vídeo propio es un `media_asset` con su original, su `master.m3u8` y sus variantes; una imagen, su original y sus anchos WebP. El catálogo referencia el asset y el reproductor, el archivo concreto (`hls_master`).

### `video_processing_jobs`: registro duradero de cada procesamiento (la cola BullMQ lo ejecuta)

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| asset_id | uuid | NN, FK → media_assets CASCADE |
| job_type | processing_job_type | NN |
| status | job_status | NN default `queued` |
| attempts | smallint | NN default 0, CK ≤ 10 |
| progress | smallint | CK `BETWEEN 0 AND 100` |
| queue_job_id | varchar(100) | |
| error_message | text | |
| requested_by | uuid | FK → users SET NULL |
| queued_at, started_at, finished_at | timestamptz | CK `finished_at IS NULL OR finished_at >= started_at` |

- Índices: `(status, queued_at)` y `(asset_id, queued_at DESC)`.
- Único parcial `(asset_id, job_type) WHERE status IN ('queued','running')`: no se pueden lanzar dos transcodificaciones del mismo vídeo a la vez.

### `video_sources`: fuentes de reproducción de cada capítulo

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| episode_id | uuid | NN, FK → episodes ON DELETE CASCADE |
| source_type | video_source_type | NN (`external` / `own`) |
| provider | varchar(40) | NN. Externa: el servicio (`bunny_stream`, `cloudflare_stream`, `vimeo`, `generic`). Propia: la `key` del proveedor de almacenamiento |
| source_url | varchar(2048) | solo para `external` |
| media_file_id | uuid | FK → media_files ON DELETE RESTRICT; solo para `own` |
| format | video_format | NN |
| quality | varchar(10) | NN default `'auto'`, CK `IN ('auto','2160p','1080p','720p','540p','480p','360p')` |
| label | varchar(40) | texto del selector («Servidor 1») |
| is_active | boolean | NN default true |
| priority | smallint | NN, CK ≥ 1 (1 = la primera que se intenta) |
| last_checked_at | timestamptz | última comprobación de disponibilidad |
| last_error_at | timestamptz | último error informado por los reproductores |
| created_by, updated_by | uuid | FK → users SET NULL |
| created_at, updated_at | timestamptz | |

Restricciones:

```sql
-- Una externa tiene URL https válida y ningún archivo; una propia tiene archivo y ninguna URL.
CONSTRAINT video_sources_kind_ck CHECK (
  (source_type = 'external'
     AND source_url IS NOT NULL
     AND media_file_id IS NULL
     AND source_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?/\S*$')
  OR
  (source_type = 'own'
     AND media_file_id IS NOT NULL
     AND source_url IS NULL)
),
CONSTRAINT video_sources_priority_uq UNIQUE (episode_id, priority) DEFERRABLE INITIALLY DEFERRED,
-- Sin fuentes duplicadas en un mismo capítulo:
CREATE UNIQUE INDEX video_sources_ext_uq ON video_sources (episode_id, source_url) WHERE source_url IS NOT NULL;
CREATE UNIQUE INDEX video_sources_own_uq ON video_sources (episode_id, media_file_id) WHERE media_file_id IS NOT NULL;
CREATE INDEX video_sources_play_idx ON video_sources (episode_id, priority) WHERE is_active;
```

Reglas de servicio, porque implican otras tablas:
- **Fuente propia**: `media_file.role` debe ser `hls_master`, o `original` con MP4 H.264, y su asset debe estar `ready`. Opcionalmente se refuerza con un *trigger*.
- **Fuente externa**:
  - El host de la URL debe estar en la lista de **servicios autorizados** (`settings` → `video.external_hosts`; cada cambio se audita).
  - Al registrarla, la API comprueba con una petición `HEAD`/`GET` limitada que responde y que el tipo coincide con `format`.
  - Solo se admiten URLs de medios reproducibles directamente (HLS, MP4, DASH). No se admiten *iframes* de reproductores ajenos: no permiten la pausa publicitaria propia ni el registro fiable del progreso, y las políticas publicitarias restringen los anuncios junto a contenido enmarcado.
- **Publicar un capítulo** exige al menos una fuente activa válida y `duration_seconds`.

## 3.8 Reproducción, historial y favoritos

### `favorites`

PK `(user_id, drama_id)`, ambas FK con CASCADE, más `created_at`. Índice `(user_id, created_at DESC)`.

### `watch_history`: estado del usuario por capítulo; alimenta el historial y «continuar viendo»

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| user_id | uuid | PK(1), FK CASCADE |
| episode_id | uuid | PK(2), FK CASCADE |
| drama_id | uuid | NN, FK CASCADE |
| position_seconds | integer | NN, CK ≥ 0 |
| duration_seconds | integer | NN, CK > 0 |
| completed | boolean | NN |
| watch_count | integer | NN default 1 |
| first_watched_at, last_watched_at | timestamptz | NN |

Índices: `(user_id, last_watched_at DESC)` y `(user_id, drama_id, last_watched_at DESC)`. Ajuste: `fillfactor = 80`.

Es una fila por usuario y capítulo, no un registro de cada reproducción: el detalle de cada una está en `playback_sessions`. Los visitantes guardan el progreso en el dispositivo y lo fusionan al registrarse.

### `playback_sessions`: una fila por reproducción (particionada por mes)

| Campo | Tipo |
|-------|------|
| id + started_at | uuid + timestamptz (PK compuesta; `started_at` es la clave de partición) |
| episode_id, drama_id | uuid NN |
| source_id | uuid: la fuente con la que terminó reproduciendo |
| user_id | uuid (NULL = visitante) |
| viewer_key | uuid NN |
| platform | client_platform NN |
| country_code | char(2) |
| start_position_seconds, max_position_seconds | integer NN |
| watched_seconds | integer NN, CK ≥ 0 |
| episode_duration_seconds | integer NN |
| qualified, completed, is_repeat | boolean NN |
| ad_break_id | uuid: la pausa que la precedió, si la hubo |
| last_heartbeat_at, ended_at, aggregated_at | timestamptz |

Índices por partición: `BRIN(started_at)`, `(episode_id, started_at)`, `(viewer_key, episode_id, started_at DESC)` y `(aggregated_at) WHERE aggregated_at IS NULL`. Retención: 13 meses.

### `playback_events`: hitos de una reproducción (particionada por mes)

| Campo | Tipo |
|-------|------|
| id + occurred_at | uuid + timestamptz (PK) |
| session_id | uuid NN |
| episode_id | uuid NN |
| source_id | uuid |
| event_type | playback_event_type NN |
| position_seconds | integer |
| error_code | varchar(60) |
| detail | jsonb (pequeño: código del reproductor, calidad, motivo del cambio de fuente) |

- Índices: `(session_id)`, `BRIN(occurred_at)`, y `(source_id, occurred_at) WHERE event_type = 'source_error'`, que el panel usa para ver la salud de las fuentes.
- Retención: 90 días.
- Los *heartbeats* **no** son eventos: se acumulan en Redis y solo actualizan `playback_sessions` (ver 04).

### `viewer_daily_activity` (particionada por mes)

PK `(day, viewer_key)`, más `user_id` y `views`. Sirve para los usuarios activos diarios, semanales y mensuales. Retención: 400 días.

### Agregados de reproducción

| Tabla | PK | Métricas |
|-------|----|----------|
| `daily_statistics` (por capítulo) | `(day, episode_id)` | `drama_id`, `starts`, `qualified_views`, `registered_views`, `guest_views`, `repeat_views`, `unique_viewers`, `completions`, `watched_seconds`, `source_errors` |
| `daily_drama_statistics` | `(day, drama_id)` | las mismas, con los únicos del drama (no son la suma de los únicos de sus capítulos) |
| `daily_platform_statistics` | `day` | `active_viewers`, `active_users`, `new_users`, `qualified_views`, `guest_views`, `completions`, `watched_seconds` |
| `period_platform_statistics` | `(period, period_start)` | los únicos semanales y mensuales cerrados |

Índices: `daily_statistics(drama_id, day)` y `daily_drama_statistics(day, qualified_views DESC)`.

## 3.9 Publicidad

### `ad_providers`

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | smallint identity | PK |
| key | varchar(40) | NN, UQ (`adsterra`, `adsense`, `admob`) |
| name | varchar(80) | NN |
| status | ad_provider_status | NN default `draft` |
| public_config | jsonb | NN default `'{}'`. Solo datos **públicos** (p. ej. `{"publisherId":"ca-pub-…"}`); el código lo valida con el esquema Zod del proveedor, que rechaza campos desconocidos |
| credentials_ref | varchar(100) | CK `^[A-Z][A-Z0-9_]*$`: **nombre** de la variable de entorno del token de informes |
| supports_reporting_api | boolean | NN default false |
| notes | text | |

### `ad_units`: cada unidad o código concreto de un proveedor

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| provider_id | smallint | NN, FK → ad_providers RESTRICT |
| key | varchar(60) | NN, UQ |
| name | varchar(100) | NN |
| format | ad_format | NN |
| platform | client_platform | NN |
| unit_ref | varchar(2048) | NN: ID de la unidad o URL del tag VAST |
| sizes | jsonb | (banners) |
| is_active | boolean | NN |

- CK: `format <> 'vast_preroll' OR unit_ref ~ '^https://'`.
- Índice: `(provider_id, is_active)`.

### `ad_placements`: lugares de la aplicación donde puede haber publicidad

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | smallint identity | PK |
| key | varchar(40) | NN, UQ (`episode_transition`, `home_feed`, `catalog_grid`, `drama_page`) |
| name | varchar(80) | NN |
| kind | ad_placement_kind | NN |
| allowed_formats | ad_format[] | NN, CK `cardinality(allowed_formats) > 0` |
| is_active | boolean | NN |
| description | text | |

- CK: `kind <> 'break' OR allowed_formats <@ ARRAY['vast_preroll','interstitial']::ad_format[]`. Una pausa entre capítulos solo admite formatos de pausa.
- CK: `kind <> 'slot' OR allowed_formats <@ ARRAY['display','native']::ad_format[]`. Un espacio en página solo admite banners.
- La lista de claves la define el código, porque cada ubicación tiene que existir en la interfaz; el panel las activa, desactiva y configura.

### `ad_placement_units`: qué unidades sirven cada ubicación, en orden

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| placement_id | smallint | PK(1), FK → ad_placements CASCADE |
| ad_unit_id | uuid | PK(2), FK → ad_units RESTRICT |
| priority | smallint | NN, CK ≥ 1 |
| is_active | boolean | NN |

- Restricción: `UQ(placement_id, priority) DEFERRABLE INITIALLY DEFERRED`.
- Regla de servicio: el formato de la unidad debe estar en `allowed_formats`.
- «Cambiar de proveedor» consiste en reordenar o activar unidades aquí; el reproductor no cambia.

### `ad_settings`: configuración global (una sola fila)

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | smallint | PK, CK `id = 1` |
| ads_enabled | boolean | NN default false |
| episodes_per_break | smallint | NN default 3, CK `BETWEEN 1 AND 20` |
| count_rule | ad_count_rule | NN default `qualified` |
| session_idle_minutes | smallint | NN default 30, CK `BETWEEN 5 AND 240`: inactividad que cierra la sesión de navegación |
| return_behavior | ad_return_behavior | NN default `new_cycle` |
| persistent_ttl_hours | smallint | NN default 24, CK `BETWEEN 1 AND 168` (solo con `keep_cycle`) |
| on_failure | ad_failure_behavior | NN default `retry_next_transition` |
| max_attempts_per_cycle | smallint | NN default 2, CK `BETWEEN 1 AND 5` |
| min_seconds_between_breaks | integer | NN default 300, CK `BETWEEN 0 AND 3600` |
| break_timeout_seconds | smallint | NN default 8, CK `BETWEEN 3 AND 30` |
| no_fill_behavior | ad_no_fill_behavior | NN default `continue` |
| updated_by | uuid | FK → users SET NULL |
| updated_at | timestamptz | NN |

Es una tabla con columnas tipadas y no claves sueltas en `settings`, porque se edita como un formulario, necesita *checks* y se lee en cada decisión de pausa (cacheada en Redis).

### `ad_breaks`: cada pausa publicitaria emitida por el servidor (particionada por mes)

| Campo | Tipo |
|-------|------|
| id + created_at | uuid + timestamptz (PK) |
| viewer_key | uuid NN |
| user_id | uuid |
| ad_session_id | uuid NN (sesión de navegación en la que se emitió) |
| platform | client_platform NN |
| placement_id | smallint NN |
| trigger_episode_id, drama_id | uuid NN (el capítulo que va a empezar) |
| counter_value | smallint NN |
| attempt_number | smallint NN default 1 (intento dentro del ciclo, para `on_failure`) |
| status | ad_break_status NN default `pending` |
| served_unit_id | uuid |
| attempts | smallint NN default 0 |
| resolved_at | timestamptz |

- Índices: `(viewer_key, created_at DESC) WHERE status = 'pending'` y `BRIN(created_at)`.
- La regla de una sola pausa pendiente por espectador se garantiza con un bloqueo en Redis (07 §7.4), porque un índice único en una tabla particionada tiene que incluir la clave de partición.

### `ad_events`: eventos registrados internamente (particionada por mes)

| Campo | Tipo |
|-------|------|
| id + occurred_at | uuid + timestamptz (PK). El cliente genera `id` y así se descartan reenvíos |
| ad_break_id | uuid (NULL en banners) |
| placement_id | smallint NN |
| ad_unit_id | uuid |
| provider_id | smallint |
| platform | client_platform NN |
| event_type | ad_event_type NN |
| viewer_key | uuid NN |
| user_id | uuid |
| page_type | varchar(30) |
| error_code | varchar(60) |

- Índices: `BRIN(occurred_at)`, `(provider_id, event_type, occurred_at)` y `(ad_break_id)`.
- Retención: 13 meses.
- Son **datos internos**: lo que el SDK del proveedor informó al cliente. No equivalen a impresiones facturables ni a ingresos.

### `daily_ad_statistics`

PK `(day, provider_id, placement_id, ad_unit_id, platform)`. Para los banners sin unidad se usa la unidad registrada: siempre la hay.

Métricas:
- Pausas: `breaks_issued`, `breaks_completed`.
- Peticiones y servicio: `requests`, `fills`, `impressions`.
- Reproducción del anuncio: `starts`, `completions`, `skips`, `clicks`.
- Fallos: `no_fills`, `errors`, `timeouts`, `blocked`.

Índice: `(provider_id, day)`.

### `ad_report_imports`

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| provider_id | smallint | FK RESTRICT |
| source | report_source | NN |
| period_start, period_end | date | NN, CK `period_end >= period_start` |
| status | job_status | NN |
| rows_imported | integer | |
| error_message | text | |
| file_asset_id | uuid | FK → media_assets SET NULL (el CSV subido) |
| started_by | uuid | |
| started_at, finished_at | timestamptz | |

### `ad_provider_reports`: métricas **oficiales** del proveedor (separadas de las internas)

| Campo | Tipo | Restricciones |
|-------|------|---------------|
| id | uuid | PK |
| provider_id | smallint | NN, FK RESTRICT |
| day | date | NN |
| external_unit_key | varchar(200) | NN (identificador de la unidad según el proveedor) |
| ad_unit_id | uuid | FK → ad_units SET NULL (si se pudo emparejar) |
| impressions, clicks | bigint | CK ≥ 0 |
| revenue | numeric(14,6) | CK ≥ 0 |
| currency | char(3) | CK `^[A-Z]{3}$` |
| import_id | uuid | NN, FK → ad_report_imports RESTRICT |
| raw | jsonb | fila original |

- Restricción: `UQ(provider_id, day, external_unit_key)`. Al reimportar se sobrescribe, porque los proveedores corrigen datos a posteriori.
- **Solo esta tabla contiene ingresos.** El panel nunca calcula ingresos a partir de `ad_events`.

### Tablas que no se crean, y por qué

- **`ad_counters` / `ad_sessions`**: el contador y la sesión de navegación publicitaria viven en Redis, con caducidad por inactividad. Escribir en PostgreSQL en cada capítulo no aporta nada que `ad_breaks` (con `ad_session_id`) no cubra ya.
- **`ad_consents`**: el consentimiento lo gestiona la CMP (cadena TCF); duplicarlo añadiría datos personales sin necesidad.
- **Tabla de dominios de scripts publicitarios**: la lista vive en el código de cada adaptador, por seguridad.

## 3.10 Sistema

### `settings`

`key varchar(100) PK`, `value jsonb NN`, `is_public boolean`, `description`, `updated_by`, `updated_at`. Las claves las define el código y cada una tiene su esquema Zod. Ejemplos:
- `site.name`
- `playback.qualify_seconds`
- `playback.qualify_ratio`
- `video.external_hosts`
- `analytics.timezone`
- `maintenance.enabled`

### Tablas de eventos sin claves foráneas

`playback_sessions`, `playback_events`, `ad_breaks`, `ad_events` y `viewer_daily_activity` no tienen FK, a propósito:
- Son de gran volumen y se purgan borrando particiones.
- Una FK añadiría bloqueos y comprobaciones en cada inserción y ataría la retención de eventos al ciclo de vida del catálogo.
- La API valida los identificadores al crear la sesión o la pausa, a partir de datos del propio servidor y no del cliente.

## 3.11 Reglas de integridad

**En la base de datos:**
- Claves foráneas y únicos.
- *Checks* de formato y rangos, incluidos los de `video_sources`.
- La FK compuesta temporada↔drama.
- Únicos parciales: un póster por drama, un `hls_master` por asset, una transcodificación activa por asset, un proveedor de almacenamiento por defecto.
- La fila única de `ad_settings`.
- El rol de la app con solo inserción en la auditoría.

**En el servicio, dentro de transacciones:**
- **Publicación**:
  - Drama: titular de derechos, póster, al menos un género y al menos un capítulo publicable.
  - Capítulo: duración y al menos una fuente activa válida.
  - Al publicar o despublicar se actualiza el contador del drama.
- **Licencias**: un job diario despublica los dramas con `license_expires_at` vencida y lo registra en la auditoría.
- **Fuentes**: los hosts externos deben estar autorizados; una fuente propia debe estar `ready`. Desactivar la última fuente activa de un capítulo publicado está prohibido (primero hay que despublicarlo).
- **Publicidad**: la unidad debe tener un formato permitido por la ubicación y no se puede activar `ads_enabled` sin ninguna ubicación con unidades activas de un proveedor `approved`.
- **Usuarios**: no se puede quitar el último `super_admin`.
- **Concurrencia en el panel**: edición optimista con `updated_at`; si ha cambiado, `409`.
- Cada cambio administrativo escribe en `admin_audit_logs` dentro de la misma transacción.

## 3.12 Búsqueda

```sql
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE FUNCTION f_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

ALTER TABLE dramas ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('spanish', f_unaccent(coalesce(title, ''))), 'A') ||
  setweight(to_tsvector('spanish', f_unaccent(coalesce(original_title, ''))), 'B') ||
  setweight(to_tsvector('spanish', f_unaccent(coalesce(synopsis, ''))), 'C')
) STORED;
```

- Búsqueda con `websearch_to_tsquery('spanish', …)` y orden por `ts_rank`.
- Autocompletado por trigramas.
- Filtros con `EXISTS` sobre las tablas de géneros y categorías.

## 3.13 Consultas estadísticas y rendimiento

**Dashboards:**
- **Nunca** leen las tablas de eventos; solo `daily_*`, `period_platform_statistics`, `daily_ad_statistics` y `ad_provider_reports`. Las respuestas se cachean en Redis 5 min.
- Periodos semanales y mensuales: `date_trunc('week'|'month', day)` sobre las tablas diarias. Los únicos salen de `period_platform_statistics` o de `viewer_daily_activity` (periodo en curso).
- Fórmulas:
  - Tiempo medio = `SUM(watched_seconds) / NULLIF(SUM(qualified_views), 0)`.
  - Finalización = `SUM(completions) / NULLIF(SUM(qualified_views), 0)`.
  - Tasa de servicio = `SUM(fills) / NULLIF(SUM(requests), 0)`.
  - Pausas completadas = `breaks_completed / breaks_issued`.

**Escritura de agregados:**
- Con `INSERT … ON CONFLICT … DO UPDATE` sumando.
- Es idempotente gracias a `aggregated_at` (sesiones) y a una marca equivalente por lote en los eventos publicitarios.

**Rendimiento:**
- **Particionado** mensual de las tablas de eventos, creado con SQL en las migraciones. Un job crea las particiones futuras y borra las vencidas.
- **Índices**: parciales sobre contenido publicado y fuentes activas; **BRIN** en columnas de tiempo de tablas de solo inserción.
- **Fuera de PostgreSQL**:
  - Los *heartbeats* y el contador de anuncios se escriben en **Redis**.
  - A PostgreSQL llega una escritura por sesión y minuto como máximo, por lotes, más los eventos publicitarios enviados por lotes desde el cliente.
- **Caché**:
  - Catálogo y configuración publicitaria en Redis, invalidados al publicar o cambiar la configuración.
  - ISR en Next.js.
- **Conexiones**: pool de Prisma limitado; PgBouncer cuando haya varias réplicas.
- **Límites**: `statement_timeout` de 5 s para la API y de 60 s para el worker.
- **Escala futura**: réplica de lectura para reportes; si el volumen de eventos lo exigiera, un almacén analítico externo sin cambiar el contrato con los clientes.

## 3.14 Notas sobre Prisma

- `@@map` y `@map` para `snake_case`, y `@default(uuid(7))`.
- Lo que Prisma no expresa se añade en la migración SQL generada, editada antes de aplicarla:
  - Particiones.
  - Índices GIN, BRIN y parciales.
  - Columnas generadas.
  - *Checks*, incluido el de `video_sources`.
  - Únicos `DEFERRABLE`.
  - FK compuesta.
  - Arrays de enum con *check*.
  - Permisos del rol de auditoría.
- Los modelos con PK compuesta (tablas particionadas) usan `@@id([id, startedAt])`, etc.
- El *seed* crea roles, permisos, géneros, categorías, las ubicaciones publicitarias del código, `ad_settings` (con la publicidad desactivada), el proveedor de almacenamiento local y el primer `super_admin` desde variables de entorno.
