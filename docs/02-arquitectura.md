# 2. Arquitectura general

## 2.1 Visión

Se usa un **monolito modular** en un único repositorio (monorepo con *npm workspaces*):

- **Tres aplicaciones**:
  - `web`: sitio público, en Next.js.
  - `admin`: panel administrativo, en Next.js.
  - `api`: backend, en Fastify.
- **Paquetes compartidos**: la base de datos (Prisma) y los contratos de la API.
- **Un solo backend y una sola base de datos.** La app móvil (Expo) de la fase 8 consumirá la misma API REST.

**Modelo de negocio:**
- Todo el contenido es gratuito, sin suscripciones ni capítulos de pago, y el registro es opcional.
- Los ingresos vienen de la **publicidad**, gestionada por un módulo independiente (`ads`) con proveedores intercambiables (ver [07-publicidad.md](07-publicidad.md)).

**Vídeo híbrido:**
- Cada capítulo tiene una o varias **fuentes**: archivos propios en almacenamiento de objetos + CDN, o URLs de servicios externos autorizados.
- El vídeo nunca pasa por la API; el cliente lo descarga del CDN o del servicio externo.

```mermaid
flowchart LR
  subgraph Clientes
    W[Web pública<br/>Next.js]
    A[Panel admin<br/>Next.js]
    M[App móvil<br/>Expo · fase 8]
  end

  subgraph Terceros
    ADP[Proveedores publicitarios<br/>Adsterra / AdSense / AdMob]
    EXT[Servicios de vídeo externos<br/>autorizados]
    CMP[CMP de consentimiento]
  end

  subgraph Borde
    CDN[(CDN)]
  end

  subgraph Backend["Backend (monolito modular · Fastify)"]
    API[API REST /v1<br/>catalog · playback · ads · media · ...]
    WK[Worker<br/>transcodificación, agregados,<br/>importación de informes]
  end

  PG[(PostgreSQL)]
  RD[(Redis<br/>caché · colas · heartbeats ·<br/>contador de anuncios)]
  OS[(Almacenamiento de objetos<br/>S3-compatible)]

  W -- HTTPS JSON --> API
  A -- HTTPS JSON --> API
  M -- HTTPS JSON --> API
  W & M -- imágenes / HLS propio --> CDN
  W & M -- vídeo de fuente externa --> EXT
  W & M -- scripts / VAST / SDK --> ADP
  W --> CMP
  A -- subida directa con URL firmada --> OS
  CDN --> OS
  API --> PG
  API --> RD
  API -- firma URLs --> OS
  WK --> PG
  WK --> RD
  WK -- HLS / variantes --> OS
  WK -- API de informes (token en variables de entorno) --> ADP
```

### Flujo de una petición típica: la ficha de un drama

1. Next.js (`web`) renderiza la página en el servidor y llama a `GET /v1/catalog/dramas/:slug`.
2. La API valida la entrada, consulta Redis (caché de catálogo) y, si no hay caché, PostgreSQL vía Prisma.
3. La respuesta trae metadatos y claves de imágenes; las imágenes se sirven desde el CDN.
4. Al pulsar *play*, el cliente pide `POST /v1/playback/sessions` y recibe la URL HLS firmada y un identificador de sesión de reproducción (ver [04-estadisticas.md](04-estadisticas.md)).

### Por qué monolito modular y no microservicios

- Un equipo pequeño con un solo despliegue avanza más rápido; no hay red entre servicios, ni contratos versionados internos, ni trazabilidad distribuida.
- Cada módulo tiene fronteras claras (rutas → servicio → repositorio) y solo se comunica con otros a través de su servicio público. Si un día un módulo necesita escalar por separado (por ejemplo, la ingesta de estadísticas), se puede extraer sin reescribirlo.
- El **worker** es el mismo código con otro punto de entrada (`worker.ts`). Separa del API las tareas pesadas (transcodificación, agregados) sin crear otro servicio.

## 2.2 Tecnologías y justificación

Estas son las tecnologías del brief, con su papel concreto:

| Capa | Tecnología | Por qué |
|------|-----------|---------|
| Web pública | Next.js (App Router) + React + TypeScript + Tailwind CSS | SSR/ISR para el SEO del catálogo y las fichas; componentes de servidor para no enviar JS innecesario; Tailwind acelera la UI responsive |
| Panel admin | Next.js + React + TypeScript + Tailwind | Mismo stack que la web, así se comparten conocimiento y configuración. Es una app separada porque se despliega en otro dominio (`admin.`) con su propia política de cookies y no añade peso a la web pública |
| API | Node.js + Fastify + TypeScript | Ligero, rápido, con validación por esquema integrada, plugins encapsulados (que encajan con los módulos) y `inject()` para pruebas sin levantar el servidor |
| Base de datos | PostgreSQL (versión 18 recomendada) | Relacional, transacciones, restricciones fuertes, búsqueda de texto completo, particionado nativo y `uuidv7()` |
| ORM | Prisma | Esquema declarativo, migraciones versionadas y tipos generados. Para lo que Prisma no modela (particiones, índices GIN, columnas generadas) se usan migraciones SQL a mano dentro del mismo flujo de Prisma Migrate |
| Caché / colas | Redis | Caché del catálogo, sesiones en caché, límite de peticiones, búfer de *heartbeats* de reproducción y colas de tareas |
| Multimedia | Almacenamiento de objetos S3-compatible + CDN + HLS | Los vídeos nunca pasan por PostgreSQL ni por la API (ver [05-multimedia.md](05-multimedia.md)) |
| Contenedores | Docker / Docker Compose | Entorno local idéntico para todos: PostgreSQL, Redis y MinIO (S3 local) |
| Móvil (fase 8) | React Native + Expo | Reutiliza TypeScript y los contratos de la API |

### Librerías complementarias propuestas (requieren tu aprobación)

Son dependencias pequeñas y estándar que el diseño necesita. No son tecnologías nuevas de infraestructura.

| Librería | Para qué | Alternativa si no se aprueba |
|----------|----------|------------------------------|
| **Zod** (+ `fastify-type-provider-zod`) | Validar entradas en la API y compartir los mismos esquemas con web, admin y móvil (`packages/contracts`) | JSON Schema puro de Fastify, que es más verboso y no se comparte tan bien |
| **argon2** | Hash de contraseñas con Argon2id | `bcrypt` |
| **BullMQ** | Colas sobre Redis para transcodificación, agregados y correos | `setInterval` en el worker, sin reintentos ni visibilidad |
| **@fastify/helmet, @fastify/cors, @fastify/rate-limit, @fastify/cookie** | Seguridad HTTP básica | — (son plugins oficiales) |
| **hls.js** | Reproducir HLS en navegadores que no lo soportan de forma nativa (Chrome/Firefox de escritorio) | Solo Safari y móviles |
| **FFmpeg** (binario en la imagen Docker del worker) | Transcodificar a HLS | Un servicio de vídeo gestionado (ver 05) |
| **Recharts** | Gráficos del dashboard admin | Tablas sin gráficos |
| **Google IMA SDK** (script del navegador) | Reproducir los anuncios **VAST pre-roll** en la pausa entre capítulos. Funciona con tags VAST de terceros (Adsterra) y con AdSense for Video | Un reproductor VAST propio: más trabajo y menos compatible |
| **CMP compatible con IAB TCF** (servicio externo; certificada por Google si se usa AdSense o AdMob) | Consentimiento de cookies y publicidad | Banner propio: válido fuera del EEE, Reino Unido y Suiza, pero no basta para los anuncios personalizados de Google en esas regiones |
| **react-native-google-mobile-ads** (fase 8) | AdMob en la app; con Expo requiere *development build* | Pre-roll VAST en la app |
| **Vitest** + **Playwright** | Pruebas unitarias/integración y E2E | — |
| **AWS SDK v3 (S3 client)** | Firmar URLs y subir a cualquier almacenamiento S3-compatible | — |

## 2.3 Módulos del backend

| Módulo | Responsabilidad | Rutas principales |
|--------|-----------------|-------------------|
| `auth` | Registro, inicio y cierre de sesión, sesiones, recuperación de contraseña, verificación de correo | `/v1/auth/*` |
| `users` | Perfil propio; gestión de usuarios (admin) | `/v1/me`, `/v1/admin/users` |
| `access` | Roles, permisos y asignaciones; *guard* `requirePermission()` | `/v1/admin/roles` |
| `taxonomy` | Géneros, categorías y etiquetas | `/v1/genres`, `/v1/admin/genres` |
| `dramas` | CRUD de dramas, publicación, archivado, destacados | `/v1/admin/dramas` |
| `seasons` | Temporadas y orden | `/v1/admin/dramas/:id/seasons` |
| `episodes` | Capítulos, orden, publicación | `/v1/admin/seasons/:id/episodes` |
| `media` | Proveedores de almacenamiento, archivos lógicos y físicos, subida firmada, trabajos de procesamiento, **fuentes de vídeo** (propias y externas) | `/v1/admin/media`, `/v1/admin/episodes/:id/sources` |
| `catalog` | Lectura pública optimizada: inicio, listados, filtros, búsqueda, ficha, relacionadas | `/v1/catalog/*`, `/v1/search` |
| `library` | Favoritos, progreso, historial, «continuar viendo» | `/v1/me/favorites`, `/v1/me/progress` |
| `playback` | Sesiones de reproducción (devuelve las fuentes ordenadas y firmadas y la pausa publicitaria si toca), *heartbeats* y eventos | `/v1/playback/*` |
| `ads` | **Módulo independiente**: proveedores, unidades, ubicaciones, frecuencia, decisión de pausa (contador), eventos publicitarios, agregados e importación de informes oficiales | `/v1/ads/config`, `/v1/ads/events`, `/v1/ads/breaks/:id/result`, `/v1/admin/ads/*` |
| `analytics` | Reportes y dashboard a partir de tablas agregadas | `/v1/admin/analytics/*` |
| `audit` | Registro de operaciones administrativas (otros módulos lo usan) | `/v1/admin/audit` |
| `settings` | Configuración de la plataforma | `/v1/settings/public`, `/v1/admin/settings` |

### Capas dentro de cada módulo

Cada módulo separa estas capas para no mezclar responsabilidades:

```
modules/dramas/
  dramas.routes.ts       # Declara rutas, esquemas y permisos. Sin lógica.
  dramas.controller.ts   # Traduce HTTP ⇄ servicio (params, status, respuesta).
  dramas.service.ts      # Reglas de negocio (publicar, validar slug, auditar).
  dramas.repository.ts   # Todas las consultas Prisma del módulo.
  dramas.schemas.ts      # Re-exporta/ajusta esquemas Zod de packages/contracts.
  dramas.errors.ts       # Errores de dominio (DramaNotFound, SlugTaken...).
  __tests__/
```

- Un controlador nunca llama a Prisma, y un repositorio nunca conoce HTTP.
- Los servicios reciben sus dependencias por parámetro (repositorio, auditoría, caché), así se prueban sin base de datos.
- Un módulo solo importa el **servicio** de otro módulo, nunca su repositorio.
- `playback` depende de `ads` solo a través de la interfaz `AdsDecisionService`, con dos operaciones: `getBreakFor()` y `onQualifiedPlayback()`.
  - Si la publicidad está desactivada, se usa una implementación nula.
  - Si `ads` falla, `playback` captura el error y continúa sin pausa.
  - La publicidad nunca puede impedir que se reproduzca un capítulo.

## 2.4 API REST

Convenciones:

- **Versionado**: prefijo `/v1`.
- **Formato**: JSON; fechas en ISO-8601 UTC; identificadores UUID en texto.
- **Paginación**:
  - Por cursor en listados públicos (`?cursor=…&limit=24`).
  - Por página en el panel (`?page=1&pageSize=50`), que necesita «ir a la página N» y totales.
- **Errores**: formato uniforme `{ "error": { "code": "DRAMA_NOT_FOUND", "message": "…", "details": … } }`.
- **Rutas**:
  - Rutas públicas: `/v1/catalog`, `/v1/search`, `/v1/auth`.
  - Rutas de usuario: `/v1/me/*`.
  - Rutas de administración: `/v1/admin/*`. Siempre exigen sesión de tipo `admin` y un permiso concreto.
- **Caché HTTP**:
  - Las respuestas del catálogo público llevan `Cache-Control` corto y `ETag`.
  - Next.js las revalida con ISR (por ejemplo, 60 s) y con revalidación bajo demanda cuando el admin publica.
- **Documentación**: OpenAPI generado desde los esquemas con `@fastify/swagger`, solo en desarrollo o protegido.

## 2.5 Seguridad

### Sesiones: tokens opacos, no JWT

| Criterio | Cookie + token opaco en BD | JWT |
|---|---|---|
| Revocar al instante (cerrar sesión, desactivar cuenta, cambiar rol) | Sí: se borra la fila | No, hasta que caduca (hace falta lista negra) |
| Web | Cookie `HttpOnly` (no accesible desde JS) | Suele acabar en `localStorage` (riesgo XSS) |
| Móvil | El mismo token en `Authorization: Bearer`, guardado en `expo-secure-store` | Igual |
| Coste | Una lectura por petición, cacheada en Redis 60 s | Ninguna lectura |

**Decisión:** tokens opacos aleatorios de 256 bits. En la base de datos solo se guarda su **hash SHA-256** (tabla `sessions`), de modo que una copia filtrada de la BD no sirve para iniciar sesión.

- **Web pública**:
  - Cookie `HttpOnly; Secure; SameSite=Lax` en el dominio del sitio.
  - 30 días de duración, renovación deslizante.
- **Panel admin**:
  - Cookie distinta en `admin.` con `SameSite=Strict`.
  - 8 h máximo y 30 min de inactividad.
  - Recomendado en la fase 7: segundo factor TOTP obligatorio para roles administrativos.
- **Móvil**: `Bearer`, con 90 días de duración y rotación al renovar.
- **CSRF**: `SameSite`, comprobación de la cabecera `Origin` en peticiones que modifican datos y token CSRF de doble envío en el panel.

### Otras medidas

- **Contraseñas**:
  - Argon2id con parámetros OWASP (memoria ≥ 19 MiB, t=2, p=1).
  - Mínimo de 10 caracteres y comprobación contra una lista de contraseñas comunes.
  - Bloqueo progresivo tras varios intentos fallidos.
- **Autorización**:
  - Roles → permisos (`drama.create`, `episode.publish`, `user.manage`, `analytics.view`…).
  - Cada ruta admin declara su permiso con `preHandler: requirePermission('drama.update')`.
  - La API es la que decide. Ocultar botones en el panel es solo comodidad.
- **Validación**: toda entrada (params, query, body, cabeceras relevantes) pasa por Zod, y se rechazan los campos desconocidos.
- **Límites de peticiones (Redis)**:
  - Globales por IP.
  - Más estrictos en `/auth/login`, `/auth/register`, recuperación de contraseña y `/playback/heartbeat`.
- **Cabeceras**: Helmet (CSP en las apps Next.js), CORS solo con los orígenes propios y HSTS.
- **Publicidad** (detalle en 07 §7.3):
  - Scripts de terceros solo en la web pública, nunca en el panel.
  - Dominios permitidos definidos en el código y CSP ajustada a ellos.
  - Banners aislados en un iframe *sandbox* cuando la política del proveedor lo permita.
  - Sin credenciales en la base de datos.
  - Sin clics ni impresiones simulados.
- **Consentimiento**: los scripts publicitarios no se cargan hasta conocer el estado de la CMP; sin consentimiento, anuncios no personalizados o ninguno.
- **Fuentes externas**: solo hosts autorizados, solo `https` y solo formatos reproducibles directamente. La API las valida al registrarlas y no hace de proxy del vídeo.
- **Subidas**:
  - URLs firmadas de corta duración (15 min) con tipo MIME y tamaño máximo fijados en la firma.
  - El worker verifica el archivo real (ffprobe o sharp) antes de marcarlo como válido.
- **Secretos**:
  - Variables de entorno validadas al arrancar con Zod; la app no arranca si falta alguna.
  - `.env` fuera del repositorio; `.env.example` sin valores reales.
- **Auditoría**: cada creación, edición, publicación, borrado, cambio de rol o activación de cuenta queda en `admin_audit_logs` con quién, qué, cuándo, desde qué IP, y los valores antes y después.
- **Errores**: nunca se devuelven trazas al cliente; se registran con `pino` (el logger de Fastify) con un identificador de petición.
