# Plataforma de dramas: diseño y planificación (fase 1, versión 2)

Documentación de arquitectura para revisión. **Todavía no hay código.** Se programará cuando se aprueben la arquitectura, la base de datos y la estructura del proyecto.

La plataforma de referencia se usó solo como guía funcional y de experiencia de usuario. Nombre, identidad visual, arquitectura, código y contenido serán propios.

**Modelo definido: FREE + ADS + BOTH** (gratis, financiado con publicidad, con alojamiento de vídeo híbrido).

**Versión 2:**
- Modelo gratuito financiado con publicidad: una pausa entre capítulos cada N capítulos, con el contador por sesión de navegación.
- Módulo publicitario independiente con proveedores intercambiables.
- Comparativa entre AdSense y Adsterra.
- Fuentes de vídeo híbridas (propias y externas), con varias por capítulo.

| Documento | Contenido |
|-----------|-----------|
| [01-nombres-e-identidad.md](01-nombres-e-identidad.md) | 10 nombres analizados, recomendación, concepto de marca, paleta, logotipo y estilo de interfaz |
| [02-arquitectura.md](02-arquitectura.md) | Arquitectura general y diagrama, tecnologías, módulos del backend (incluido `ads`), API REST y seguridad |
| [03-base-de-datos.md](03-base-de-datos.md) | Modelo entidad-relación y diseño completo de PostgreSQL: seguridad, contenido, multimedia (`video_sources`, `media_files`, `storage_providers`, `video_processing_jobs`), reproducción y **publicidad** |
| [04-estadisticas.md](04-estadisticas.md) | Reglas de registro de reproducciones, antifraude, almacenamiento, reportes y **estadísticas publicitarias** (internas frente a oficiales) |
| [05-multimedia.md](05-multimedia.md) | Subida y procesamiento HLS, fuentes externas, CDN, alternativas evaluadas y reproductor (selección y cambio de fuente, reintento, progreso) |
| [06-estructura-y-plan.md](06-estructura-y-plan.md) | Estructura de carpetas, panel administrativo, plan por etapas, requisitos y **decisiones pendientes** |
| [07-publicidad.md](07-publicidad.md) | **AdSense frente a Adsterra y recomendación**, arquitectura del módulo publicitario, regla de frecuencia y contador, flujo de reproducción con anuncios, «Gestión de publicidad» y privacidad |

Los diagramas están en Mermaid. Se ven directamente en GitHub, en VS Code (con la extensión *Markdown Preview Mermaid Support*) y en la mayoría de visores de Markdown.
