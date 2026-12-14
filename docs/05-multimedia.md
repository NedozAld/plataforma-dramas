# 5. Almacenamiento, distribución multimedia y reproductor (versión 2: modelo híbrido)

## 5.1 Principios

- Los archivos **nunca** se guardan en PostgreSQL ni atraviesan la API. La API solo **firma** URLs y registra los metadatos en `media_assets` (archivo lógico) y `media_files` (cada archivo físico).
- **Modelo híbrido.** Cada capítulo tiene **una o varias fuentes** (`video_sources`):
  - **Propias** (`own`): subidas por el panel al almacenamiento de objetos, procesadas a HLS y servidas por el CDN.
  - **Externas** (`external`): una URL `https` de un servicio externo **autorizado** (por ejemplo Bunny Stream o Cloudflare Stream contratados por la plataforma, o el servidor de un licenciante que lo permita).
  - La API **no** hace de intermediario de ninguna de las dos.
- Los navegadores y la app descargan imágenes y vídeo del **CDN**, nunca del almacenamiento directamente.
- El vídeo se entrega en **HLS** (lista `.m3u8` + segmentos de unos 4–6 s) con varias calidades. Así el reproductor adapta la calidad a la conexión y el contenido empieza rápido.

## 5.2 Flujo de subida y procesamiento

```mermaid
sequenceDiagram
  participant AD as Panel admin
  participant API as API /v1/admin/media
  participant OS as Almacenamiento (privado)
  participant Q as Cola (Redis/BullMQ)
  participant W as Worker (FFmpeg / sharp)
  participant PG as PostgreSQL

  AD->>API: POST /uploads {tipo, mime, tamaño, nombre}
  API->>PG: media_assets (pending_upload) + media_files (original)
  API-->>AD: URL(s) firmada(s) de subida (multipart si > 100 MB, 15 min)
  AD->>OS: sube el archivo directamente
  AD->>API: POST /uploads/:id/complete
  API->>OS: verifica que el objeto existe y su tamaño
  API->>PG: status = uploaded
  API->>PG: video_processing_jobs (queued)
  API->>Q: encola "procesar"
  W->>OS: descarga el original
  W->>W: ffprobe/sharp: valida tipo real, duración, resolución
  W->>OS: sube HLS (360p/540p/720p[/1080p]) o variantes de imagen (WebP)
  W->>PG: asset ready, media_files (hls_master/variantes/WebP), job succeeded, duración
  AD->>API: crea la fuente propia del capítulo (video_sources: own → media_file hls_master)
  AD->>API: asocia el archivo al capítulo o drama (o ya venía asociado)
```

- **Imágenes:** se generan variantes WebP (y AVIF opcional) en varios anchos (por ejemplo 240, 480 y 960 px para pósters). El frontend pide el ancho adecuado con `srcset`.
- **Vídeo:**
  - Entrada: MP4 o MOV (H.264/H.265).
  - Salida: HLS H.264 + AAC, perfiles 360p, 540p y 720p, y 1080p solo si el original lo tiene.
  - El worker genera además la miniatura del capítulo, que el panel puede sustituir.
- **Estados:** el panel ve en tiempo real `subiendo → procesando → listo / error`, consultando el estado cada pocos segundos. Un capítulo no se puede publicar sin un vídeo `ready`.
- **Reemplazo:** subir un vídeo nuevo crea otro asset. El anterior queda sin referencias y el job de huérfanos lo borra a los 7 días, lo que permite deshacer.

## 5.3 Fuentes externas

Alta desde el panel (pantalla «Fuentes» de cada capítulo):

1. El administrador pega la URL y elige el servicio, el formato (HLS, MP4 o DASH), la calidad, la etiqueta y la prioridad.
2. La API valida:
   - Que el host está en la lista de servicios autorizados (`settings.video.external_hosts`) y que la URL es `https`.
   - Que una petición limitada (`HEAD`, o `GET` de los primeros bytes o del manifiesto) responde `200` con un tipo coherente (`application/vnd.apple.mpegurl`, `video/mp4`…).
   - Que las cabeceras CORS permiten reproducir desde nuestro dominio. Sin CORS, hls.js no puede cargar HLS en Chrome o Firefox.
3. La fuente queda registrada y se audita. Si el servicio externo firma sus URLs con un token, el adaptador de ese proveedor genera la URL firmada al crear la sesión de reproducción, con un secreto que está en las variables de entorno.

**No se admiten** *iframes* de reproductores ajenos ni URLs de servicios no autorizados. Con un iframe no se puede garantizar:
- La pausa publicitaria propia.
- El registro fiable del progreso y las estadísticas.
- El cumplimiento de las políticas publicitarias sobre contenido enmarcado.

Salud de las fuentes:
- Los reproductores informan de los errores (`playback_events.source_error`).
- El panel muestra las fuentes con más fallos.
- Un job nocturno comprueba las fuentes externas activas (`last_checked_at`).

## 5.4 Organización de las claves

```
originals/videos/{assetId}/{nombre-saneado}.mp4         (privado, nunca en el CDN)
originals/images/{assetId}.{ext}                        (privado)
public/images/{assetId}/{ancho}.webp                    (CDN)
hls/{assetId}/master.m3u8                               (CDN, acceso firmado)
hls/{assetId}/{altura}p/index.m3u8 · seg_00001.ts       (CDN, acceso firmado)
```

- La clave usa el `assetId` y no el título, así renombrar un drama no obliga a mover archivos.
- Las imágenes procesadas son públicas con caché de un año (`immutable`), porque una imagen nueva tiene un asset nuevo y por tanto una URL nueva.

## 5.5 Protección del vídeo

- Los segmentos HLS se sirven con **URLs o cookies firmadas del CDN**, que caducan unas horas después de emitirse. La API las emite al crear la sesión de reproducción. Así no se puede enlazar el vídeo desde otros sitios de forma indefinida.
- Esto **no** es DRM. Si en el futuro hiciese falta protección fuerte (contenido con licencia que lo exija), se añadiría DRM con Widevine y FairPlay, que es costoso y normalmente requiere un servicio gestionado. No se incluye en la primera etapa.
- CORS del CDN: solo los dominios propios (la app móvil no lo necesita).

## 5.6 Alternativas evaluadas

### Almacenamiento + CDN

| Opción | Ventajas | Inconvenientes |
|--------|----------|----------------|
| **Cloudflare R2 + Cloudflare CDN** | Sin coste por tráfico de salida (lo que más pesa en vídeo); API S3; CDN global incluido; URLs firmadas con Workers o *signed URLs* | Las URLs firmadas del CDN requieren configurar un Worker o reglas; ecosistema menos completo que AWS |
| AWS S3 + CloudFront | Estándar de la industria, *signed cookies* nativas, muy completo | El tráfico de salida es caro con mucho vídeo |
| Backblaze B2 + Bunny CDN | Muy barato; Bunny es sencillo y tiene *token authentication* | Dos proveedores que coordinar |
| Bunny Storage + Bunny CDN | Un solo proveedor, barato, *token auth* simple | Menos herramientas que S3 para el resto de la plataforma |

### Transcodificación

| Opción | Ventajas | Inconvenientes |
|--------|----------|----------------|
| **Worker propio con FFmpeg** (en Docker, BullMQ) | Coste mínimo, control total, sin depender de un proveedor, mismo código que el backend | Hay que operar la CPU de transcodificación; los vídeos largos tardan |
| Servicio gestionado (Cloudflare Stream, Bunny Stream, Mux) | Subes el MP4 y te devuelve HLS, miniaturas y analítica; cero operación | Coste por minuto almacenado y entregado; más dependencia del proveedor |

### Recomendación

1. **Cloudflare R2 + Cloudflare CDN** para todo (imágenes, originales y HLS).
2. **Worker propio con FFmpeg** para el HLS. Los dramas cortos (capítulos de 1–3 min) se transcodifican en segundos, así que el coste de CPU es bajo.
3. En desarrollo local, **MinIO** en Docker como S3, con el mismo código.

Como todo usa la API S3, cambiar de proveedor (por ejemplo, a S3 + CloudFront) es cuestión de configuración y no de código.

Si prefieres no operar la transcodificación, la alternativa es **Bunny Stream** o **Cloudflare Stream**. En ese caso el worker solo registraría el identificador del vídeo del proveedor, y `media_assets` lo guardaría en `object_key`/`metadata`.

## 5.7 Reproductor

### Selección de fuente

1. `POST /v1/playback/sessions` devuelve las **fuentes activas del capítulo ordenadas por `priority`**: URL firmada si es propia, URL del servicio si es externa, más `format`, `quality` y `label`. También devuelve la pausa publicitaria, si toca (ver 07).
2. El reproductor descarta las incompatibles con el dispositivo:
   - HLS necesita soporte nativo (Safari, iOS, Android) o MSE para hls.js.
   - DASH solo se acepta si el dispositivo tiene MSE.
   - MP4 funciona en todos.
3. Intenta la primera compatible. Ante un **error fatal** (red, manifiesto inválido, 403/404, o 10 s sin arrancar), registra `source_error` y pasa **automáticamente** a la siguiente fuente (`source_switch`), conservando la posición.
4. El usuario puede **cambiar de fuente** a mano desde el menú «Servidor» (las etiquetas configuradas).
5. Si todas fallan, se muestra un **error claro** («No se pudo reproducir este capítulo») con los botones **Reintentar** (vuelve a pedir la sesión, por si las URLs firmadas caducaron) y **Probar otro servidor**, y la opción de informar del problema.

### Progreso y continuar viendo

- Los *heartbeats* cada 15 s actualizan `playback_sessions` y, si hay usuario, `watch_history`.
- Al cerrar o pausar se envía un último evento con `sendBeacon`.
- Al abrir un capítulo con progreso, se ofrece «Continuar desde mm:ss».
- Los visitantes guardan el progreso en el dispositivo.

### Integración con la publicidad

- La pausa se ejecuta **antes** de cargar el capítulo, en la pantalla de transición. El reproductor de contenido no se monta hasta que termina, así que es imposible interrumpir un capítulo.
- El reproductor no conoce proveedores: solo llama a `AdOrchestrator.runBreak(adBreak)` y espera un resultado. Detalle en 07 §7.5.

### Implementación

- **Web:**
  - `<video>` nativo + **hls.js** (HLS en Chrome y Firefox de escritorio) + **IMA SDK** para el pre-roll VAST.
  - Controles propios, atajos de teclado, «siguiente capítulo» y reproducción automática con cuenta atrás.
  - Pruebas en Chrome, Firefox, Safari y Edge de escritorio, y en Safari iOS y Chrome Android.
- **Móvil (fase 8):** `expo-video` (HLS nativo) y el adaptador publicitario de la app.
- Los mismos eventos van al módulo `playback`: `start`, `first_frame`, `pause`, `resume`, `seek`, `source_error`, `source_switch`, `complete` y `end`.
