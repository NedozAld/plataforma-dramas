# 4. Estadísticas de reproducción y de publicidad (versión 2)

## 4.1 Principios

1. **Cargar la página no cuenta.** Solo cuenta cuando el reproductor está realmente reproduciendo.
2. **El servidor decide.** El cliente informa de lo que ocurre; el servidor calcula el tiempo visto y si la reproducción es válida, y descarta lo imposible.
3. **PostgreSQL no recibe cada evento.** Los eventos frecuentes van a Redis; PostgreSQL recibe una fila por reproducción y los agregados diarios.
4. **Los reportes leen agregados**, nunca eventos en bruto.
5. **Tres niveles separados**:
   - **Sesión** (`playback_sessions`): una por reproducción, con tiempo, progreso, si es válida y si se completó.
   - **Eventos** (`playback_events`): hitos como inicio, primer fotograma, errores y cambios de fuente.
   - **Historial** (`watch_history`): el estado del usuario por capítulo.
6. **Lo interno no son ingresos.** Las métricas publicitarias internas miden lo que vio el cliente; las impresiones facturables y los ingresos solo vienen de los informes oficiales del proveedor.

## 4.2 Ciclo de vida de una reproducción

```mermaid
sequenceDiagram
  participant P as Reproductor (web/móvil)
  participant API as API /v1/playback
  participant R as Redis
  participant W as Worker
  participant PG as PostgreSQL

  P->>API: POST /sessions {episodeId, position} (en el primer evento "playing")
  API->>API: valida capítulo publicado, límite de peticiones, viewer_key
  API->>R: crea pb:{sessionId} (episodio, viewer, inicio, duración)
  API-->>P: {sessionId, playbackToken, hlsUrl firmada, heartbeatEvery: 15}
  loop cada 15 s mientras reproduce
    P->>API: POST /heartbeat {sessionId, token, position, playing:true}
    API->>R: suma tiempo visto (acotado), actualiza posición máxima
  end
  P->>API: POST /end {sessionId, position} (pausa larga, fin, cierre: sendBeacon)
  W->>R: cada 60 s lee sesiones con cambios
  W->>PG: UPSERT playback_sessions (+ watch_history si hay usuario)
  W->>PG: sesiones cerradas → suma en daily_*statistics (idempotente)
```

**Identificación del espectador (`viewer_key`):**
- Usuario registrado: su `user_id`.
- Visitante: un UUID aleatorio en una cookie *first-party* (web) o en el almacenamiento del dispositivo (móvil).

No se usan huellas digitales del navegador. La IP solo se usa para el límite de peticiones y no se guarda en las tablas de estadísticas.

## 4.3 Reglas de registro

| Concepto | Regla |
|----------|-------|
| **Inicio** | Se crea la sesión con el primer evento `playing` real del reproductor; no se crea al cargar la página ni con la reproducción automática silenciada. Métrica: `starts` |
| **Tiempo reproducido** | En cada *heartbeat*, el servidor suma `min(segundos desde el último heartbeat, intervalo × 1,5)`, solo si el cliente estaba reproduciendo. Un cliente no puede declarar más tiempo del que ha pasado en el reloj del servidor. El total se limita a `duración × 1,2` por sesión |
| **Progreso** | `max_position_seconds` = la posición máxima informada, limitada a la duración del capítulo. Se guarda también en `watch_history` para «continuar viendo» |
| **Reproducción válida** (`qualified`) | Tiempo visto ≥ **30 s**, o ≥ **50 %** de la duración si el capítulo dura menos de 60 s. Los umbrales están en `settings` (`playback.qualify_seconds`, `playback.qualify_ratio`) |
| **Finalización** | `max_position ≥ 90 %` de la duración **y** tiempo visto ≥ 50 % de la duración. Así, adelantar hasta el final no cuenta como terminado |
| **Repetición** | Si el mismo `viewer_key` tiene otra reproducción válida del mismo capítulo en los últimos **30 min**, la nueva no suma `qualified_views` (es la misma visualización retomada). Si fue hace más de 30 min, sí suma, con `is_repeat = true` y `repeat_views` |
| **Registrado / visitante** | Según haya `user_id`; se guarda en `registered_views` / `guest_views` |
| **Fecha y hora** | `started_at` en UTC. El día del agregado se calcula en la zona horaria de la plataforma (`settings.analytics.timezone`, p. ej. `America/Mexico_City`) para que «hoy» coincida con el del negocio |
| **Drama y capítulo** | Ambos se guardan en cada sesión, tomados del servidor (no del cliente) |
| **Fin de sesión** | Llamada a `/end`, o 2 min sin *heartbeat* (caducidad en Redis). Una sesión retomada tras 2 min es una sesión nueva |

## 4.4 Protección contra duplicados y manipulación

- **Token de sesión de reproducción:**
  - Firmado con HMAC (`sessionId`, `viewer_key`, `episodeId`, caducidad).
  - Un *heartbeat* con un token de otro espectador o de otro capítulo se rechaza.
- **Límites:**
  - Un *heartbeat* cada 10 s como mínimo por sesión; más rápido se ignora.
  - Como máximo 3 sesiones abiertas por `viewer_key`; abrir más cierra la más antigua.
  - Límite de creación de sesiones por IP en Redis.
- **Acotado en el servidor:** tiempo por *heartbeat*, tiempo total y posición, como se describe arriba.
- **Bots:**
  - Se descartan los *user agents* conocidos de bots.
  - Las sesiones de una misma IP con un número anómalo de reproducciones por hora se marcan y no cuentan en los agregados. El umbral está en `settings`.
- **Idempotencia:**
  - `aggregated_at` evita sumar dos veces una sesión aunque el worker se reinicie.
  - Cada lote se agrega en una transacción.
- **Reconstrucción:**
  - Mientras haya detalle (13 meses), los agregados de cualquier día se pueden recalcular desde `playback_sessions` con un comando del worker (`stats:rebuild --day 2027-03-01`).
  - Sirve para corregir reglas o limpiar fraude detectado tarde.

## 4.5 Por qué no sobrecarga PostgreSQL

Ejemplo: 1000 personas viendo a la vez generan unos 67 *heartbeats* por segundo.

| Dónde | Escrituras |
|-------|-----------|
| Redis | Todas: unos 67/s, trivial para Redis |
| `playback_sessions` | Un *upsert* por sesión activa cada 60 s, en lotes: unas 17 filas/s, agrupadas en una sola sentencia por lote |
| `watch_history` | Igual, solo para usuarios registrados |
| `daily_*statistics` | Un *upsert* por capítulo, drama y día en cada lote de sesiones cerradas |

Además:
- Las tablas de eventos están particionadas por mes, sus índices son pequeños y borrar datos antiguos es un `DROP` instantáneo.
- El dashboard solo lee las tablas `daily_*` y lo cachea 5 min.
- Si algún día el volumen fuese muy alto (decenas de miles de espectadores simultáneos), la ingesta (`playback`) se puede sacar del monolito o volcar los eventos a un almacén analítico (ClickHouse, BigQuery) sin cambiar el contrato con los clientes. Hoy no hace falta.

## 4.6 Métricas del dashboard y su origen

| Métrica | Fuente |
|---------|--------|
| Total de dramas, temporadas, capítulos y usuarios | `COUNT` sobre tablas de catálogo y usuarios (cacheado 5 min) |
| Usuarios activos (día, semana, mes) | `daily_platform_statistics` / `period_platform_statistics` / `viewer_daily_activity` |
| Total de visualizaciones | `SUM(qualified_views)` de `daily_platform_statistics` |
| Dramas y capítulos más vistos | `daily_drama_statistics` / `daily_statistics` en el rango elegido |
| Reproducciones diarias, semanales y mensuales | `daily_platform_statistics` agrupado con `date_trunc` |
| Tiempo medio de reproducción | `SUM(watched_seconds) / SUM(qualified_views)` |
| Porcentaje de finalización | `SUM(completions) / SUM(qualified_views)` |
| Embudo por capítulo (inicios → válidas → completas) | `daily_statistics` |
| Abandono por capítulo de un drama | Válidas del capítulo N entre válidas del capítulo 1 |
| Salud de las fuentes | `daily_statistics.source_errors` y `playback_events` (`source_error`, `source_switch`) por fuente |

Presentación en el panel:
- Tarjetas de KPI.
- Gráfico de líneas de reproducciones diarias, con selector de 7, 30 o 90 días.
- Barras con el top 10 de dramas y capítulos.
- Tabla con los capítulos de cada drama y su embudo.
- Exportación a CSV de cualquier tabla.


## 4.7 Estadísticas de publicidad

### Registro interno

- El `AdOrchestrator` envía **por lotes** (cada 10 s o al cerrar, con `sendBeacon`) los eventos que el SDK del proveedor expone: `request`, `filled`, `impression`, `start`, `complete`, `skip`, `click`, `no_fill`, `error`, `timeout` y `blocked`.
- Cada evento lleva un `id` generado en el cliente. El servidor descarta los repetidos (Redis 24 h + PK) y los que no correspondan a una pausa emitida para ese espectador.
- Los **clics** solo se registran cuando el SDK los notifica (por ejemplo, el IMA SDK emite `CLICK`). Nunca se capturan clics dentro del iframe del anunciante ni se intenta inferirlos.
- Una pausa (`ad_breaks`) se cierra con un único resultado, aunque lleguen informes repetidos.
- Un job agrega cada 5 min en `daily_ad_statistics` por día, proveedor, ubicación, unidad y plataforma.

### Métricas oficiales del proveedor

- Se importan a `ad_provider_reports` mediante:
  - La API del proveedor, si existe y está autorizada: AdSense Management API y, para Adsterra, su API de publisher, cuyo acceso hay que confirmar.
  - Un CSV descargado del panel del proveedor.
- Cada importación queda en `ad_report_imports`. Una nueva importación del mismo día sobrescribe la anterior, porque los proveedores corrigen sus cifras.
- **Los ingresos solo aparecen aquí** y en el panel se muestran como «Datos del proveedor». El panel nunca estima ingresos a partir de los eventos internos.

### Panel de publicidad

| Vista | Contenido | Fuente |
|-------|-----------|--------|
| Resumen | Pausas emitidas y completadas, tasa de servicio (`fills/requests`), impresiones internas, fallos | `daily_ad_statistics` |
| Por periodo | Día, semana y mes (`date_trunc`) | `daily_ad_statistics` |
| Por proveedor | Comparativa de servicio, errores, *timeouts* y bloqueos | `daily_ad_statistics` |
| Por ubicación | Ubicaciones más usadas y su rendimiento | `daily_ad_statistics` |
| Errores de integración | Últimos errores con código, unidad y plataforma; importaciones fallidas | `ad_events` (últimas 24 h) y `ad_report_imports` |
| Datos oficiales | Impresiones, clics e ingresos por día y unidad, con la fecha de la última importación | `ad_provider_reports` |
| Conciliación | Impresiones internas frente a oficiales por día y unidad. La diferencia es normal (bloqueadores, filtrado de tráfico inválido del proveedor); una gran desviación es una alerta | ambas tablas |
