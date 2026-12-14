# 7. Publicidad: modelo, proveedores y arquitectura

## 7.1 Modelo de negocio

- Todo el contenido publicado es **gratuito**. No hay suscripciones, ni capítulos de pago, ni muros de registro.
- Los visitantes exploran y reproducen sin cuenta. El registro solo añade favoritos, historial y «continuar viendo» sincronizados.
- Los ingresos vienen de la **publicidad**:
  - Una **pausa publicitaria entre capítulos**, cada N capítulos reproducidos (N = 3 al inicio, configurable).
  - Banners en las páginas, opcionales y configurables por ubicación.
- **Nunca** se interrumpe un capítulo en reproducción: no hay *mid-roll* ni superposiciones sobre el vídeo.

## 7.2 Comparativa: Google AdSense frente a Adsterra

> Investigado en las páginas oficiales de ambos y en fuentes secundarias (enlaces al final). Algunos puntos no se pudieron confirmar en documentación oficial; se marcan como **sin verificar**. Ninguno de los dos acepta un sitio automáticamente: los dos revisan la solicitud.

| Criterio | Google AdSense | Adsterra |
|----------|----------------|----------|
| Aprobación | Revisión del sitio contra las políticas del programa. Exige contenido propio o con derechos | Revisa y puede rechazar cualquier sitio a su criterio. Según Adsterra, no exige tráfico mínimo |
| **Derechos del contenido** | Prohíbe mostrar anuncios junto a contenido protegido sin autorización, o junto a enlaces a ese contenido. Para vídeo exige **tener los derechos legales para monetizarlo** | Tiene un procedimiento de denuncias de *copyright*. Fuentes secundarias indican que rechaza sitios que infringen derechos de terceros (**sin verificar** en sus términos oficiales) |
| Anuncio entre capítulos (vídeo) | **AdSense for Video (AFV)**: pre-roll mediante el **IMA SDK** o un reproductor compatible con VAST 3 / VPAID 2. Requiere aprobación específica. Un tercero cita un mínimo de ~2 millones de impresiones de vídeo al mes (**sin verificar**, no aparece en la documentación de Google) | **VAST pre-roll**: se pide el código VAST a la plataforma o al gestor de cuenta y se pega en el reproductor. Sus guías citan Video.js, JW Player y otros. Hay una contradicción entre sus propias páginas sobre si se puede elegir desde el panel (**confirmar con soporte**) |
| Intersticial a pantalla completa | **Vignette** (Auto ads): aparece **entre cargas de página**, la decide Google y no se puede disparar con un evento propio como «fin del capítulo 3». En una SPA con navegación en el cliente su comportamiento hay que probarlo | El intersticial va incluido en el formato *Social Bar*; tampoco se controla el momento exacto |
| Banners en páginas | Display, in-feed, in-article, multiplex y anchor. Calidad alta de anunciantes | Display banner y Native banner |
| Formatos agresivos | No tiene | **Popunder**, *Social Bar*, *In-Page Push* y *Smartlink*. Abren ventanas o capas sin que el usuario lo pida; chocan con «no interrumpir» y empeoran la experiencia |
| App móvil (fase 8) | AdSense es solo web. En la app se usa **AdMob** (Google), con su propia aprobación | No hay SDK móvil documentado en las páginas revisadas (**sin verificar**); el pre-roll VAST sí se puede reproducir en la app |
| Consentimiento | En el **EEE, Reino Unido y Suiza**, para anuncios personalizados exige una **CMP certificada por Google integrada con IAB TCF**. Sin ella, solo anuncios no personalizados o limitados | Hay que cumplir igualmente las leyes de privacidad de cada región; no se encontró un requisito de CMP certificada |
| Calidad y riesgo | Anunciantes filtrados, poco riesgo de *malvertising* | Inventario más permisivo. Hay que limitar los formatos y vigilar redirecciones no deseadas |
| Informes oficiales | API de AdSense Management (OAuth) | Estadísticas en su panel (y API de publisher; **confirmar** acceso y formato) |

### Advertencia previa a cualquier proveedor: los derechos del contenido

Los dos proveedores, y la ley, exigen que la plataforma tenga **derecho a distribuir y monetizar** cada drama. Esto incluye las **fuentes externas**: un vídeo alojado en otro servicio solo puede registrarse si ese servicio está autorizado y el uso está permitido por el titular. Monetizar dramas sin licencia supone el rechazo o la suspensión de la cuenta publicitaria, retirada de ingresos y riesgo legal.

Por eso el diseño incluye en cada drama los campos de **titular de derechos y vigencia de la licencia** (ver 03).

### Recomendación

1. **Inicio: Adsterra**, limitado a formatos que respetan la experiencia:
   - **VAST pre-roll** en la pausa entre capítulos.
   - **Native banner** o **display banner** en el inicio, el catálogo y la ficha.
   - **Desactivados** Popunder, Social Bar, In-Page Push y Smartlink.

   Motivos:
   - Es el único de los dos con el que se puede montar **ya** la pausa entre capítulos que pide el negocio, sin un umbral alto de tráfico de vídeo.
   - Su VAST funciona con el mismo reproductor (IMA SDK / VAST).
2. **En paralelo:** preparar la solicitud a **Google AdSense**. Hace falta:
   - Licencias documentadas.
   - Las páginas legales (privacidad, términos, contacto).
   - La CMP certificada si hay tráfico del EEE, Reino Unido o Suiza.
   - Contenido editorial propio (sinopsis originales).

   Cuando haya aprobación y tráfico, solicitar **AdSense for Video** para la pausa entre capítulos y AdSense display para las páginas. Suele ofrecer mejor calidad de anuncios y menos riesgo de reputación.
3. **App móvil:** **AdMob**, con un intersticial en la misma transición, o el mismo pre-roll VAST.

Gracias a la capa de abstracción (§7.3), pasar de uno a otro, o usar uno como respaldo del otro, es **configuración en el panel**, no cambios de código del reproductor.

## 7.3 Arquitectura del módulo publicitario

El módulo `ads` está **separado** de catálogo, capítulos, usuarios y reproducción. El reproductor no conoce ningún proveedor: solo pregunta «¿toca pausa publicitaria?» y ejecuta la que le indiquen.

```mermaid
flowchart LR
  subgraph Cliente web / móvil
    NAV[Navegación entre capítulos]
    PL[Reproductor]
    ORQ[AdOrchestrator<br/>regla, tiempo límite, informe]
    subgraph Adaptadores
      VAST[VastAdapter<br/>IMA SDK · Adsterra VAST / AFV]
      DISP[DisplayAdapter<br/>Adsterra banner · AdSense]
      MOB[AdMobAdapter · fase 8]
      NONE[NoopAdapter]
    end
    CMP[CMP / consentimiento]
  end

  subgraph API
    PB[playback]
    ADS[ads<br/>decisión de pausa, configuración, eventos, reportes]
  end

  NAV -->|POST /playback/sessions| PB
  PB -->|¿pausa pendiente?| ADS
  PB -->|adBreak o null| ORQ
  ORQ --> VAST & DISP & MOB & NONE
  ORQ -->|resultado| ADS
  CMP --> ORQ
  ORQ -->|fin| PL
```

### En el servidor (módulo `ads`)

| Responsabilidad | Detalle |
|-----------------|---------|
| Configuración | Proveedores, unidades, ubicaciones y frecuencia (`ad_*`). Expone `GET /v1/ads/config?platform=web` con la configuración **pública** que necesita el cliente: IDs públicos y tags VAST, nunca credenciales |
| Decisión de pausa | Contador por espectador y emisión de `ad_breaks`. `playback` le pregunta a `ads` mediante una interfaz (`AdsDecisionService.getBreakFor(viewer, episode)`); si `ads` está desactivado o falla, devuelve `null` y la reproducción sigue |
| Ingesta de eventos | `POST /v1/ads/events` (por lotes, con límite de peticiones) y `POST /v1/ads/breaks/:id/result` |
| Informes | Agregados internos diarios e importación de métricas **oficiales** del proveedor (API o CSV) en tablas separadas |

### En el cliente

- **`AdOrchestrator`** (paquete compartido `packages/ads-client`, usado por la web y luego por la app):
  - Recibe el `adBreak` de la API.
  - Comprueba el consentimiento.
  - Elige el adaptador de la unidad indicada.
  - Aplica un **tiempo límite** (8 s por defecto) y prueba las unidades de respaldo si la configuración lo permite.
  - Informa del resultado.
- **Contrato de cada adaptador**:

  ```ts
  interface AdAdapter {
    readonly provider: string;            // 'adsterra' | 'adsense' | 'admob' | 'none'
    readonly formats: AdFormat[];         // 'vast_preroll' | 'display' | 'native' | 'interstitial'
    init(config: PublicProviderConfig, consent: ConsentState): Promise<void>;
    playBreak(unit: AdUnitConfig, container: HTMLElement, signal: AbortSignal): Promise<AdBreakOutcome>;
    renderSlot(unit: AdUnitConfig, container: HTMLElement): Promise<SlotOutcome>;
    destroy(): void;
  }
  type AdBreakOutcome = 'completed' | 'skipped' | 'no_fill' | 'error' | 'timeout' | 'blocked';
  ```

- Añadir un proveedor es escribir un adaptador nuevo y darlo de alta en el panel. El reproductor, la navegación y la API de reproducción no cambian.

### Carga segura de scripts

- Los scripts de anuncios se cargan **solo** en la web pública, **nunca** en el panel admin, y solo después de conocer el estado del consentimiento.
- Se cargan desde una lista de dominios permitidos por proveedor, que el código define al crear el adaptador; el panel no puede añadir dominios.
- Por eso la CSP de la web incluye únicamente esos dominios en `script-src`/`frame-src`/`connect-src`. Las redes publicitarias usan muchos dominios, así que la CSP se despliega primero en modo `report-only` y luego se ajusta.
- Los banners de Adsterra se pueden aislar en un `<iframe sandbox>` servido desde un subdominio propio (`ads.`) para que el JavaScript de terceros no acceda al DOM de la app.
  - Para AdSense **no** se hará así: sus políticas restringen colocar su código dentro de iframes; hay que confirmarlo en la política vigente antes de implementarlo.
- Las cookies de sesión son `HttpOnly`, así que un script publicitario no puede leerlas.
- Los adaptadores nunca simulan clics ni recargan anuncios automáticamente, y la interfaz no incluye textos que inviten a pulsar anuncios. Cada anuncio lleva la etiqueta visible «Publicidad».

### Credenciales

- En PostgreSQL solo se guardan **identificadores públicos**: ID de publisher (`ca-pub-…`), IDs de unidad y URL del tag VAST.
- Los secretos (tokens de la API de informes de Adsterra, OAuth de AdSense) viven en **variables de entorno o en un gestor de secretos**. La tabla `ad_providers` guarda solo el **nombre** de la referencia (`credentials_ref = 'ADSTERRA_REPORTS_TOKEN'`), nunca el valor.

## 7.4 Regla de frecuencia: una pausa cada N capítulos por sesión de navegación

### Qué cuenta como «capítulo reproducido»

- Un capítulo suma al contador cuando su sesión de reproducción es **válida**: ≥ 30 s vistos, o ≥ 50 % si dura menos de 60 s (las mismas reglas de 04). Así, saltar rápido de capítulo en capítulo **no** suma ni dispara anuncios.
- Hay un ajuste alternativo (`count_rule = started`) que cuenta cualquier inicio, pero no se recomienda.

### Sesión de navegación

El contador pertenece a una **sesión de navegación del espectador** (`ad session`), no al dispositivo para siempre.

- Empieza con la primera reproducción.
- **Termina tras `session_idle_minutes` (30 min por defecto) sin actividad de reproducción.** Los *heartbeats* cuentan como actividad, así que ver capítulos largos no la corta.
- Es el mismo criterio que usan las herramientas de analítica para definir una «visita».
- Vive en el servidor (Redis, clave `ads:session:{viewerKey}`, con caducidad que se renueva con cada actividad). Contiene `sessionId`, `counter`, `pendingBreakId`, `lastBreakAt` y `failedAttempts`.
- Así es coherente entre pestañas y no se puede reiniciar borrando datos del navegador.

### Ciclo con N = 3 (configuración recomendada)

1. Se ve el capítulo 1 de forma válida → contador = 1.
2. Capítulo 2 → contador = 2.
3. Capítulo 3 → contador = 3 = N. El servidor marca **pausa pendiente**.
4. El usuario pide el capítulo 4 → `POST /playback/sessions` devuelve `adBreak`. Se muestra la **pantalla de transición** con el título del capítulo 4 y el espacio del anuncio, etiquetado «Publicidad».
5. **El anuncio se muestra correctamente.** El SDK confirma la impresión: `impression`, y después `complete` o `skip`. El servidor cierra la pausa y **pone el contador a 0**; empieza el capítulo 4.
6. Los capítulos 4, 5 y 6 vuelven a sumar, y antes del 7 hay otra pausa, siempre dentro de la misma sesión de navegación.

### ¿Qué pasa si alguien termina tres capítulos y se va?

Se controla con `return_behavior`:

| Valor | Al volver **en la misma sesión** (antes de 30 min) | Al volver **en otra sesión** (después de 30 min sin actividad) |
|-------|------------------------------------------|------------------------------------------|
| **`new_cycle`** (por defecto, recomendado) | La pausa pendiente sigue: anuncio antes del siguiente capítulo | **Empieza un ciclo nuevo**: contador = 0, la pausa pendiente se descarta (`expired`) y no hay anuncio hasta completar otros N capítulos |
| `keep_cycle` | Igual | Se conservan el contador y la pausa pendiente durante `persistent_ttl_hours` (24 h por defecto): al volver hay anuncio antes del primer capítulo |

Es un sistema sencillo y predecible: un anuncio cada N capítulos **seguidos**, y quien vuelve otro día no recibe un anuncio nada más llegar.

### Si el anuncio no se muestra correctamente

Hay dos ajustes independientes.

**`no_fill_behavior`**, para la pausa en curso:
- `continue` (por defecto): se informa `no_fill`/`error`/`timeout`/`blocked` y **empieza el capítulo**.
- `fallback_then_continue`: antes se prueba la siguiente unidad de la ubicación (por ejemplo, otro proveedor).

**`on_failure`**, para el contador:
- `retry_next_transition` (por defecto): el contador **no** se reinicia (aún no se ha mostrado un anuncio). Se vuelve a intentar en la siguiente transición entre capítulos, hasta `max_attempts_per_cycle` intentos (2 por defecto). Si se agotan, el ciclo se cierra y el contador vuelve a 0, para no intentarlo en cada capítulo.
- `reset`: cualquier resultado cierra el ciclo.

En **ningún caso** el usuario queda bloqueado. Tampoco se muestra una pantalla de espera que simule un anuncio cargado: si no hay anuncio, la transición dura solo lo que tarda en arrancar el vídeo. Con un bloqueador de anuncios se registra `blocked` y se continúa.

### Casos concretos

| Situación | Comportamiento (con la configuración por defecto) |
|-----------|----------------|
| **Cambia de drama** | El contador sigue sumando: es por sesión de navegación, no por drama |
| **Recarga la página** | Sin efecto; si había una pausa pendiente, se ofrece **la misma** (mismo `adBreakId`) |
| **Otra pestaña** | Comparte sesión y contador. Si dos pestañas piden capítulo a la vez con una pausa pendiente, un bloqueo atómico (`SET NX` en Redis) hace que **ambas reciban la misma pausa**; la primera que informa la cierra y la otra continúa sin anuncio. Nunca hay dos anuncios por una misma pausa |
| **Cierra la pestaña durante el anuncio y vuelve pronto** | Misma sesión: la pausa sigue pendiente y se ofrece en el siguiente capítulo |
| **Cierra y vuelve después de 30 min** | Sesión nueva: ciclo nuevo, sin anuncio inmediato (`new_cycle`) |
| **Otro dispositivo, usuario registrado** | La clave es el `user_id`: si usa dos dispositivos a la vez comparten la sesión; si cambia de dispositivo tras 30 min de inactividad, empieza un ciclo nuevo |
| **Otro dispositivo, visitante** | Cada dispositivo tiene su `viewer_key` y su sesión |
| **Inicia sesión a mitad de ciclo** | La sesión del visitante pasa al usuario: se conserva el **mayor** de los dos contadores y la pausa pendiente si la hubiera |
| **Navegación muy rápida** | No suma (regla de reproducción válida). Además: intervalo mínimo entre pausas (5 min por defecto), una sola pausa pendiente a la vez y `adBreakId` idempotente |
| **Redis pierde datos** | Empieza una sesión nueva: como mucho se retrasa un anuncio. Las pausas emitidas y sus resultados quedan en `ad_breaks` |

### Parámetros configurables desde el panel

| Parámetro | Por defecto | Rango |
|-----------|-------------|-------|
| `ads_enabled` | desactivado hasta tener un proveedor aprobado | |
| `episodes_per_break` (N) | 3 | 1–20 |
| `count_rule` | `qualified` | `qualified` / `started` |
| `session_idle_minutes` | 30 | 5–240 |
| `return_behavior` | `new_cycle` | `new_cycle` / `keep_cycle` |
| `persistent_ttl_hours` (solo `keep_cycle`) | 24 | 1–168 |
| `on_failure` | `retry_next_transition` | `retry_next_transition` / `reset` |
| `max_attempts_per_cycle` | 2 | 1–5 |
| `no_fill_behavior` | `continue` | `continue` / `fallback_then_continue` |
| `min_seconds_between_breaks` | 300 | 0–3600 |
| `break_timeout_seconds` | 8 | 3–30 |
| Proveedor, unidades y ubicaciones | vía `ad_placement_units` | |

## 7.5 Flujo de reproducción con anuncios

```mermaid
sequenceDiagram
  participant U as Usuario
  participant C as Cliente (navegación + reproductor)
  participant API as API playback
  participant ADS as Módulo ads
  participant AD as Adaptador (VAST/Display)

  U->>C: «Siguiente capítulo» o reproducción automática
  C->>API: POST /playback/sessions {episodeId, viewerKey}
  API->>ADS: getBreakFor(viewer, episode)
  ADS-->>API: adBreak {id, placement, units[]} | null
  API-->>C: {session, sources[], adBreak}
  alt hay adBreak y publicidad activa
    C->>C: pantalla de transición «Publicidad» (el capítulo no ha empezado)
    C->>AD: playBreak(unit, contenedor, tiempo límite 8 s)
    AD-->>C: completed / skipped / no_fill / error / timeout / blocked
    C->>ADS: POST /ads/breaks/:id/result {outcome, unit}
    ADS->>ADS: cierra la pausa (idempotente). Con impresión, contador = 0; si falló, se aplica on_failure
  end
  C->>C: elige la fuente de vídeo compatible de mayor prioridad
  C->>API: heartbeats (ver 04)
  Note over API,ADS: al validarse la sesión, playback avisa a ads: contador +1
```

Separación de responsabilidades:
- `playback` solo **pregunta** y **avisa** («sesión válida»), mediante la interfaz del módulo `ads`.
- La lógica de frecuencia está entera en `ads`.

## 7.6 Panel administrativo: «Gestión de publicidad»

| Pantalla | Funciones | Permiso |
|----------|-----------|---------|
| Estado general | Interruptor global de publicidad, proveedor principal y de respaldo, resumen del día, alertas (tasa de errores alta, proveedor sin servir) | `ads.view` / `ads.manage` |
| Proveedores | Alta y edición de proveedores (datos públicos, estado de aprobación, nombre de la referencia de credenciales), activar o desactivar | `ads.manage` |
| Unidades | Unidades de cada proveedor: formato, plataforma, identificador o tag VAST, activa o inactiva | `ads.manage` |
| Ubicaciones | `episode_transition`, `home_feed`, `catalog_grid`, `drama_page`: activar, formato, unidades por prioridad | `ads.manage` |
| Frecuencia y comportamiento | Todos los parámetros de §7.4: N capítulos, regla de conteo, duración de la sesión de navegación, comportamiento al volver, reintentos, intervalo mínimo, tiempo límite y comportamiento sin anuncio. Incluye un **simulador** que muestra, con la configuración elegida, en qué capítulos aparecería la pausa | `ads.manage` |
| Estadísticas | Internas (pausas, peticiones, servidos, impresiones, completados, clics registrados, fallos) por día, semana y mes, por proveedor y por ubicación. Pestaña **separada** «Datos oficiales del proveedor» con impresiones, clics e ingresos importados | `ads.view` |
| Errores de integración | Últimos errores por proveedor, unidad y código; tasas de `no_fill`, `timeout` y `blocked`; importaciones fallidas | `ads.view` |
| Importaciones | Importar el CSV del proveedor o lanzar una importación por API; historial | `ads.reports.import` |

Todos los cambios de configuración quedan en `admin_audit_logs`. Los cambios de frecuencia se aplican en menos de 1 min, que es lo que dura la caché de configuración en Redis.

## 7.7 Privacidad y consentimiento

- **CMP**:
  - Una plataforma de gestión del consentimiento compatible con **IAB TCF**, certificada por Google si se usa AdSense o AdMob con tráfico del EEE, Reino Unido o Suiza.
  - Para el resto de regiones, un banner de cookies que cumpla la ley del país de operación (por ejemplo, LFPDPPP en México, LGPD en Brasil, Ley 1581 en Colombia; a revisar con asesoría legal).
- Sin consentimiento, se usan anuncios no personalizados si el proveedor lo permite, o no se carga ningún script publicitario.
- El `viewer_key` del contador es un identificador propio de primera parte, necesario para la frecuencia. No se comparte con proveedores ni se usa para perfilar.
- Las páginas obligatorias (privacidad, cookies, términos, contacto) son requisito previo para pedir la aprobación de cualquier proveedor.

## 7.8 Fuentes consultadas

- Políticas del programa AdSense: https://support.google.com/publisherpolicies/answer/48182
- Contenido protegido en AdSense (blog oficial): https://adsense.googleblog.com/2012/08/
- AdSense for Video (IMA SDK, requisitos): https://support.google.com/adsense/answer/1705822 y https://support.google.com/adsense/answer/1706011
- Anuncios vignette: https://support.google.com/adsense/answer/16531962
- Requisito de CMP certificada (EEE, Reino Unido, Suiza): https://support.google.com/adsense/answer/13554116
- Formatos de Adsterra: https://adsterra.com/blog/quick-publishers-manual-to-ad-formats
- VAST de Adsterra: https://adsterra.com/vast y https://adsterra.com/blog/es/monetizar-sitio-web-con-vast-video-ads
- Términos de publishers de Adsterra: https://adsterra.com/publishers-terms-cpa/
- Denuncias de copyright en Adsterra: https://adsterra.com/report-copyright-infringement/
- Fuente secundaria (umbral de AFV, sin verificar): https://www.monetizemore.com/blog/does-adsense-offer-video-ads/
