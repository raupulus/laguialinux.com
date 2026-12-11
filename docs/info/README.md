# Índice Maestro de Documentación Técnica Viva (`docs/info/`)

Bienvenido al índice maestro de la documentación técnica viva del frontend de **La Guía Linux** (`laguialinux.com` y `news.laguialinux.com`).

Este directorio contiene la verdad técnica verificada del código implementado en este repositorio.

---

## 1. Documentación General y Guías de Sistema

- **[Sistema de Diseño y Tokens UI](DESIGN.md)**: Paletas de color, tokens CSS `@theme` de Tailwind v4, tipografía y reglas de contraste.
- **[Catálogo de Componentes UI](COMPONENTS.md)**: Inventario de componentes Vue implementados y estado de verificación.
- **[Comandos del Repositorio](commands.md)**: Scripts de desarrollo, generación estática, actualización cron de feeds/sitemaps y suites de tests.
- **[Decisiones Técnicas y ADRs](decisiones-tecnicas.md)**: Justificación del stack (Nuxt 4, Tailwind v4, Pinia, `@nuxt/icon`, arquitectura multi-tenant, Nginx estático sin Node.js ni Apache2, cron de sincronización SEO).
- **[Plantilla de Módulo](_MODULE_TEMPLATE.md)**: Estructura estándar obligatoria para documentar nuevos módulos.

---

## 2. Módulos Técnicos Implementados

| Módulo | Archivo | Código Fuente | Estado | Propósito |
| :--- | :--- | :--- | :--- | :--- |
| **Núcleo Multi-Tenant** | [`platform-core.md`](platform-core.md) | `composables/usePlatform.ts` | `Activo` | Configuración reactiva multi-tenant (`laguialinux` vs `news`) y flag `seoIndexing` por variables de entorno. |
| **Cliente API REST V2** | [`api-client.md`](api-client.md) | `composables/useApiClient.ts`, `utils/asyncDataFallback.ts` | `Activo` | Consumo tipado 100% dinámico de la API V2 con `ETag`/`304`, caché SWR, preservación resiliente de hidratación SSG (`status !== 404`), resolución dinámica de `platform_id` y backoff `429`. |
| **Estado de Navegación** | [`navigation-state.md`](navigation-state.md) | `stores/navigation.ts` | `Activo` | Store Pinia para mega-menú con recuento real de categorías desde API, modal de búsqueda `Cmd+K` y drawer móvil. |
| **Maquetación y Temas** | [`theme-layout.md`](theme-layout.md) | `layouts/default.vue` | `Activo` | Estructura esquelética accesible (skip-link, único landmark `<main>`), acentos dinámicos y estilos base. |
| **SEO, Feeds RSS y Cron** | [`seo-feeds-cron.md`](seo-feeds-cron.md) | `composables/useSeoEngine.ts`, `server/routes/`, `scripts/` | `Activo` | Motor SEO universal, canónicas multi-dominio, `sitemap.xml`, RSS granulares, `kernel-releases.json` y sincronización por cron en servidor. |

---

## 3. Integración con APIs de Terceros / Backend

- **[Integración con API REST V2](apis/api-v2.md)**: Cómo consumimos los endpoints de plataformas, categorías, etiquetas, contenidos, contacto y newsletter desde el frontend.
  - Especificación oficial de la API: [`docs/apis/api-v2/README.md`](../apis/api-v2/README.md).

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
