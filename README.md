# Tramia

Plataforma de microdramas y series cortas en streaming, gratuita y financiada con publicidad entre capítulos.

| Parte | Carpeta | Puerto | Tecnología |
| --- | --- | --- | --- |
| Web pública | `apps/web` | 3000 | Next.js 16, React 19, Tailwind 4, hls.js |
| Panel de administración | `apps/admin` | 3001 | Next.js 16, React 19, Tailwind 4 |
| API | `apps/api` | 4000 | Fastify 5, Zod 4 |
| Worker (vídeo, estadísticas) | `apps/api/src/worker.ts` | — | FFmpeg, cola en PostgreSQL |
| Base de datos | `packages/db` | 5432 | PostgreSQL 19, Prisma 7 |
| Contratos compartidos | `packages/contracts` | — | Zod |

El diseño completo está en [`docs/`](docs/).

## Requisitos locales

- Node.js 26 y npm 11
- PostgreSQL 19 con las extensiones `citext`, `pg_trgm` y `unaccent`
- Un servidor compatible con Redis en `127.0.0.1:6379` (en Windows se usa Microsoft Garnet: `infra/dev/start-redis.ps1`)
- FFmpeg y ffprobe en el `PATH`

## Puesta en marcha

```powershell
copy .env.example .env      # y rellena las contraseñas
npm install
npm run db:generate
npm run db:migrate          # aplica las migraciones
npm run db:seed             # roles, géneros, ajustes y el primer administrador
```

Después, cada uno en su terminal:

```powershell
powershell -File infra/dev/start-redis.ps1
npm run dev -w @tramia/api
npm run worker -w @tramia/api
npm run dev -w @tramia/web
npm run dev -w @tramia/admin
```

- Web: http://localhost:3000
- Panel: http://localhost:3001 (usuario `SEED_ADMIN_EMAIL` del `.env`)

## Pruebas

```powershell
npm run db:test          # restricciones de la base de datos (crea y borra una BD temporal)
npm run typecheck
```

## Publicidad

La publicidad está **desactivada** por defecto y no se puede activar sin un proveedor aprobado con una unidad activa.
Solo se muestran anuncios reales servidos por el SDK del proveedor (VAST mediante Google IMA en la web), uno antes de
empezar un capítulo cada N capítulos. Si no hay anuncio, falla o tarda, el capítulo empieza sin esperar.

## Producción (pendiente)

No hay nada desplegado. Antes de publicar hace falta, como mínimo:

- Alojamiento para la API, el worker, PostgreSQL y Redis, y un almacenamiento de objetos (S3/R2) con CDN para el vídeo.
- Un proxy inverso que enrute `/api` a la API con *streaming* (las subidas grandes no deben pasar por Next).
- `COOKIE_SECURE=true`, `COOKIE_DOMAIN` y `CORS_ORIGINS` con los dominios reales.
- Textos legales revisados (`/legal/*` son borradores) y un aviso de consentimiento de cookies.
- Derechos sobre todo el contenido publicado.
