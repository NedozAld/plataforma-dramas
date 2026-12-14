# 6. Estructura del proyecto, panel administrativo y plan de desarrollo (versión 2)

## 6.1 Estructura de carpetas (monorepo con npm workspaces)

```
tramia/
├─ apps/
│  ├─ web/                         # Sitio público (Next.js)
│  │  └─ src/
│  │     ├─ app/                   # /, /dramas, /drama/[slug], /drama/[slug]/[temporada]/[capitulo],
│  │     │                         # /buscar, /genero/[slug], /entrar, /registro, /perfil, /mi-lista,
│  │     │                         # /historial, /privacidad, /cookies, /terminos, /contacto
│  │     ├─ components/            # UI: tarjetas, carruseles, filtros, transición entre capítulos
│  │     ├─ player/                # Reproductor: selección de fuente, hls.js, reintentos, eventos
│  │     ├─ ads/                   # Montaje de AdOrchestrator, espacios de banner y CMP (solo la capa web)
│  │     └─ lib/api/               # Cliente HTTP tipado (packages/contracts)
│  ├─ admin/                       # Panel administrativo (Next.js, subdominio admin.)
│  │  └─ src/app/                  # ver §6.2
│  ├─ api/                         # Backend (Fastify)
│  │  ├─ src/
│  │  │  ├─ server.ts              # Arranque HTTP
│  │  │  ├─ worker.ts              # Arranque del worker (colas BullMQ y tareas programadas)
│  │  │  ├─ app.ts                 # Construye Fastify: registra plugins y módulos
│  │  │  ├─ config/env.ts          # Variables de entorno validadas con Zod
│  │  │  ├─ plugins/               # prisma, redis, auth, permissions, rate-limit, cors/helmet,
│  │  │  │                         # error-handler, request-id, swagger
│  │  │  ├─ modules/
│  │  │  │  ├─ auth/               # registro, login, sesiones, recuperación
│  │  │  │  ├─ users/              # perfil propio y gestión de usuarios
│  │  │  │  ├─ access/             # roles, permisos, requirePermission()
│  │  │  │  ├─ taxonomy/           # géneros y categorías
│  │  │  │  ├─ dramas/             # dramas, imágenes, destacados, slugs, licencias
│  │  │  │  ├─ seasons/
│  │  │  │  ├─ episodes/
│  │  │  │  ├─ media/              # storage providers, assets, files, jobs, video sources
│  │  │  │  │  ├─ storage/         #   adaptador S3 (firma de URLs) por proveedor
│  │  │  │  │  └─ external/        #   validación de fuentes externas y firmado por servicio
│  │  │  │  ├─ catalog/            # lectura pública optimizada y cacheada
│  │  │  │  ├─ library/            # favoritos, historial, continuar viendo
│  │  │  │  ├─ playback/           # sesiones, heartbeats, eventos, entrega de fuentes
│  │  │  │  ├─ ads/                # MÓDULO PUBLICITARIO INDEPENDIENTE
│  │  │  │  │  ├─ ads.routes.ts            # /v1/ads/* y /v1/admin/ads/*
│  │  │  │  │  ├─ ads.controller.ts
│  │  │  │  │  ├─ config.service.ts        # proveedores, unidades, ubicaciones, ajustes
│  │  │  │  │  ├─ decision.service.ts      # contador (Redis), emisión e idempotencia de pausas
│  │  │  │  │  ├─ events.service.ts        # ingesta y deduplicación de eventos
│  │  │  │  │  ├─ reports.service.ts       # agregados y consultas del panel
│  │  │  │  │  ├─ providers/               # un archivo por proveedor: esquema de public_config
│  │  │  │  │  │  ├─ adsterra.ts           #   y cliente de la API de informes (si existe)
│  │  │  │  │  │  ├─ adsense.ts
│  │  │  │  │  │  └─ index.ts             # registro de proveedores conocidos
│  │  │  │  │  ├─ ads.repository.ts
│  │  │  │  │  ├─ ads.schemas.ts
│  │  │  │  │  └─ __tests__/
│  │  │  │  ├─ analytics/          # reportes de reproducción
│  │  │  │  ├─ audit/              # escritura y consulta de admin_audit_logs
│  │  │  │  └─ settings/
│  │  │  ├─ jobs/                  # media-process, sources-healthcheck, stats-flush,
│  │  │  │                         # stats-aggregate, ads-aggregate, ads-report-import,
│  │  │  │                         # license-expiry, partitions-maintain, orphans-cleanup,
│  │  │  │                         # sessions-cleanup
│  │  │  └─ shared/                # errores base, paginación, tiempo, transacciones
│  │  └─ test/                     # integración (Fastify inject + PostgreSQL/Redis en Docker)
│  └─ mobile/                      # Fase 8: Expo
├─ packages/
│  ├─ db/                          # Prisma: schema.prisma, migrations/ (con SQL extra), seed.ts
│  ├─ contracts/                   # Esquemas Zod + tipos de la API (api, web, admin, mobile)
│  ├─ ads-client/                  # AdOrchestrator + interfaz AdAdapter + adaptadores
│  │                               #   (vast-ima, adsterra-banner, adsense-display, noop);
│  │                               #   el adaptador AdMob se añade en la fase 8
│  └─ config/                      # tsconfig, ESLint, Prettier, preset de Tailwind
├─ infra/
│  ├─ docker-compose.yml           # postgres, redis, minio
│  ├─ docker/                      # Dockerfiles (api/worker con ffmpeg, web, admin)
│  └─ scripts/
├─ e2e/                            # Playwright
├─ docs/
├─ .env.example
└─ package.json
```

### Reglas de separación

- **Apps y paquetes:**
  - `apps/*` importan `packages/*`, nunca otra app.
  - `packages/db` solo lo usa `apps/api`.
  - `packages/contracts` y `packages/ads-client` no dependen de nada del servidor.
- **Capas dentro de cada módulo:** `routes` (declaración) → `controller` (HTTP) → `service` (reglas) → `repository` (Prisma).
  - Un controlador no llama a Prisma.
  - Un repositorio no conoce HTTP.
  - La validación vive en los esquemas Zod.
- **Módulo `ads`:**
  - Ningún otro módulo importa sus repositorios ni sus tablas.
  - `playback` solo usa la interfaz `AdsDecisionService`, cuya implementación nula funciona con la publicidad desactivada.
  - Desactivar o eliminar un proveedor no exige tocar `playback`, `catalog`, `episodes` ni el reproductor.
- **Proveedores en el cliente:** el código que conoce a cada proveedor vive en `packages/ads-client/adapters/*`. El reproductor (`apps/web/src/player`) solo importa `AdOrchestrator`.

### Pruebas

| Nivel | Herramienta | Qué cubre |
|-------|-------------|-----------|
| Unitarias | Vitest | Reglas de publicación, de estadísticas, del **contador de anuncios** (ciclo, pestañas concurrentes, cambio de drama, inicio de sesión a mitad de ciclo, intervalo mínimo, cierre de la sesión por inactividad con `new_cycle`/`keep_cycle`, reintentos con `on_failure`) y selección de fuente |
| Integración | Vitest + Fastify `inject` + PostgreSQL/Redis | Rutas, transacciones, *checks* de la BD (`video_sources`, `ad_placements`), idempotencia de `ad_breaks` |
| E2E | Playwright | Ver 4 capítulos seguidos y comprobar exactamente una pausa antes del 4.º; sin anuncio disponible → el capítulo empieza; fallo de la fuente 1 → cambio a la fuente 2; CRUD del panel |
| Seguridad | Pruebas dedicadas + `npm audit` | 403 sin permiso, IDOR, límites de peticiones, CSRF, ausencia de scripts publicitarios en el panel, ausencia de secretos en las respuestas de `/v1/ads/config` |

## 6.2 Panel administrativo

| Sección | Funciones | Permisos |
|---------|-----------|----------|
| Dashboard | KPIs de contenido, usuarios, reproducción y publicidad (resumen), gráficos de 7/30/90 días | `analytics.view` |
| Dramas | Crear, editar, archivar, publicar; géneros y categorías; país y año; **titular de derechos y licencia**; destacar; imágenes (póster, fondo, galería, promocionales) | `drama.*`, `media.upload` |
| Temporadas y capítulos | Crear, ordenar (arrastrar), número de capítulo, miniatura, duración, publicar | `season.*`, `episode.*` |
| **Fuentes** (dentro de cada capítulo) | Añadir una fuente propia (subir el vídeo o elegirlo de la biblioteca) o externa (URL validada); prioridad, calidad, etiqueta, activar o desactivar; salud de la fuente | `source.manage`, `media.upload` |
| Multimedia | Biblioteca de archivos, estado de procesamiento, reintentar trabajos, proveedores de almacenamiento | `media.manage` |
| Usuarios | Buscar, ver actividad (sesiones, reproducciones, auditoría), editar datos permitidos, activar y desactivar, asignar roles | `user.view`, `user.manage` |
| Roles y permisos | Crear y editar roles y asignar permisos | `role.manage` |
| **Gestión de publicidad** | Estado general (interruptor), proveedores, unidades, ubicaciones, frecuencia y comportamiento, estadísticas (internas y oficiales), errores de integración, importaciones. Detalle en 07 §7.6 | `ads.view`, `ads.manage`, `ads.reports.import` |
| Estadísticas | Reproducción: rankings, embudos, abandono, tiempo medio, finalización, salud de fuentes | `analytics.view` |
| Auditoría | Registro filtrable por usuario, acción, entidad y fecha | `audit.view` |
| Configuración | Ajustes de la plataforma (`settings`), incluidos los hosts de vídeo externos autorizados | `settings.update` |

## 6.3 Plan de desarrollo por etapas

Cada fase termina con un entregable revisable y **tu aprobación**.

| Fase | Contenido | Criterio de cierre |
|------|-----------|--------------------|
| **1. Análisis y planificación** | Requisitos, arquitectura, tecnologías, **modelo de negocio y publicidad** | Documentos 01–07 aprobados, incluido el proveedor publicitario inicial |
| **2. Base de datos** | `schema.prisma`, migración inicial con el SQL extra (particiones, *checks* de `video_sources` y `ad_placements`, índices), *seed* | La migración aplica en un PostgreSQL limpio y pasan las pruebas de las restricciones |
| **3. Interfaces** | Sistema de diseño; maquetas de la web (incluida la **pantalla de transición con publicidad**, los espacios de banner y el selector de servidor), del panel (incluida «Gestión de publicidad») y versiones *responsive* | Maquetas aprobadas |
| **4. Backend núcleo** | Monorepo y Docker; Fastify y plugins; autenticación, roles y permisos, auditoría; taxonomía, dramas, temporadas, capítulos y usuarios; OpenAPI | Pruebas de integración verdes |
| **5. Multimedia y reproducción** | Proveedores de almacenamiento, subida firmada, worker FFmpeg e imágenes, **fuentes propias y externas**, reproductor con selección y cambio de fuente, progreso, continuar viendo, `playback` con *heartbeats* y eventos | Un capítulo con dos fuentes (propia y externa) se reproduce; si falla una, pasa a la otra; el progreso se guarda |
| **6. Frontend público y panel** | Web: inicio, catálogo, búsqueda, ficha, reproducción, registro opcional, perfil, favoritos, historial. Panel: CRUD completo, fuentes, usuarios y roles | Flujos completos en local y *responsive* verificado |
| **7. Publicidad** | Módulo `ads` (configuración, sesión de navegación y contador, pausas, eventos), `ads-client` con `NoopAdapter` y `VastAdapter` (IMA SDK); adaptador de banners del proveedor elegido; CMP y páginas legales; «Gestión de publicidad» en el panel | Con N = 3: exactamente una pausa antes del capítulo 4, 7, 10… dentro de una sesión de navegación; quien vuelve tras 30 min empieza un ciclo nuevo sin anuncio inmediato; ninguna pausa duplicada entre pestañas; sin anuncio, el capítulo empieza sin bloqueo; desactivar la publicidad no cambia nada más |
| **8. Estadísticas y reportes** | Agregados de reproducción y de publicidad, dashboard con gráficos, importación de informes oficiales, conciliación | Las cifras del dashboard coinciden con escenarios de prueba conocidos |
| **9. Pruebas y despliegue** | E2E, seguridad, carga de la ingesta (*heartbeats* y eventos publicitarios), optimización, copias de seguridad, monitorización, 2FA de administradores, despliegue y **solicitud de aprobación al proveedor publicitario** con el sitio ya publicado | Producción estable; lista de seguridad completa |
| **10. Aplicación móvil** | Expo, `expo-video`, sesión Bearer, misma API; adaptador publicitario móvil (AdMob o pre-roll VAST) en la misma transición entre capítulos | Builds de prueba consumiendo la API de producción |

El orden se basa en una **porción vertical**:

1. Un administrador crea un drama con un capítulo y dos fuentes.
2. Un visitante lo ve.
3. Ve tres capítulos y recibe la pausa (primero con `NoopAdapter`, que se resuelve al instante).
4. Las cifras llegan al dashboard.

Este recorrido valida pronto las partes con más riesgo antes de pulir las pantallas secundarias.

## 6.4 Requisitos

### Funcionales

| Área | Requisitos |
|------|------------|
| Acceso | Todo el contenido publicado es gratuito, sin registro obligatorio. El registro opcional activa favoritos, historial y continuar viendo |
| Público | Inicio (destacados, recientes, continuar viendo, filas por género), catálogo con filtros, búsqueda, ficha con temporadas, capítulos y galería, reproductor con varias fuentes y navegación entre capítulos, perfil |
| Publicidad | Modelo **FREE + ADS + BOTH**. Pausa entre capítulos cada N capítulos válidos por sesión de navegación (N = 3, configurable), nunca durante un capítulo; banners en ubicaciones configurables; proveedor intercambiable; continuar siempre si no hay anuncio |
| Panel | Contenido, fuentes, multimedia, usuarios, roles, gestión de publicidad, estadísticas, auditoría, configuración |
| Estadísticas | Reproducción (04) y publicidad (04 §4.7), con las métricas internas separadas de las oficiales |

### No funcionales

| Atributo | Objetivo |
|----------|----------|
| Rendimiento | p95 del catálogo < 200 ms; LCP < 2,5 s en 4G; arranque de vídeo < 2 s sin pausa publicitaria; una pausa sin anuncio no añade más de 1 s |
| Disponibilidad | 99,5 %; copias de seguridad diarias con PITR. Si el proveedor publicitario cae, la reproducción no se ve afectada |
| Seguridad | 02 §2.5 y 07 §7.3; OWASP ASVS nivel 1 |
| Privacidad | CMP, datos mínimos, ninguna credencial en la BD, sin compartir `viewer_key` con terceros |
| Cumplimiento | Solo contenido con derechos de distribución y monetización registrados; políticas del proveedor publicitario |
| Accesibilidad | WCAG 2.1 AA |
| Mantenibilidad | TypeScript estricto, módulos con capas separadas, contratos compartidos, CI con lint, tipos y pruebas |

## 6.5 Decisiones pendientes de tu aprobación

1. **Nombre**: Tramia (pendiente de verificar marca y dominios) o una alternativa.
2. **Proveedor publicitario inicial**: **Adsterra**, solo con VAST pre-roll y banners nativos o display (sin popunder ni Social Bar). Preparar en paralelo la solicitud a AdSense y AdSense for Video. AdMob en la app (07 §7.2).
3. **Regla de conteo** (todo configurable desde el panel):
   - Cuentan los capítulos con reproducción válida (30 s / 50 %).
   - El contador se conserva durante la **sesión de navegación**, aunque cambie de drama, y termina tras 30 min sin actividad.
   - Se reinicia **al mostrarse correctamente** el anuncio.
   - Quien vuelve en otra sesión empieza un **ciclo nuevo** (`new_cycle`).
   - Si el anuncio falla, se reintenta en la siguiente transición, hasta 2 intentos por ciclo.
   - Intervalo mínimo entre pausas: 5 min. Tiempo límite del anuncio: 8 s. Sin anuncio, el capítulo continúa.
4. **Fuentes externas**: solo URLs directas (HLS, MP4, DASH) de hosts autorizados; sin iframes.
5. **Derechos**: no se puede publicar un drama sin titular de derechos registrado, y se despublica automáticamente al caducar la licencia.
6. **Librerías nuevas**: Google IMA SDK, una CMP compatible con TCF y, en la fase 10, `react-native-google-mobile-ads`. Se suman a las ya propuestas: Zod, argon2, BullMQ, hls.js, FFmpeg, Recharts, Vitest y Playwright.
7. **Sesiones**: tokens opacos en lugar de JWT (sin cambios).
8. **Multimedia propia**: Cloudflare R2 + CDN con un worker FFmpeg propio (sin cambios).
9. **Fuera de la primera etapa**: valoraciones y comentarios, subtítulos, varios idiomas, perfiles múltiples, notificaciones push y DRM. Las suscripciones y los pagos quedan **descartados** por el modelo de negocio.
