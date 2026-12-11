# Módulo: Motor SEO, Sitemaps, Feeds RSS y Sincronización Cron (`seo-feeds-cron`)

> **Ruta del código**: [`composables/useSeoEngine.ts`](../../composables/useSeoEngine.ts), [`utils/contentRouting.ts`](../../utils/contentRouting.ts), [`server/routes/`](../../server/routes/), [`scripts/refresh_static_feeds.mjs`](../../scripts/refresh_static_feeds.mjs), [`scripts/cron_sync.sh`](../../scripts/cron_sync.sh)  
> **Estado**: `Activo`

---

## 1. Qué hace y qué NO hace

### Qué hace
- Centraliza la emisión de metadatos HTML (`<title>`, `<meta name="description">`, `robots`, `googlebot`), etiquetas OpenGraph, Twitter Cards, `<link rel="canonical">`, autodescubrimiento RSS/Atom (`<link rel="alternate" type="application/rss+xml">` y `application/atom+xml`) y marcado estructurado Schema.org JSON-LD escapado contra ruptura de `<script>` (`WebSite`, `TechArticle`, `NewsArticle`, `Organization`, `WebPage`, `BreadcrumbList`).
- Gobierna de forma unificada la indexación de motores de búsqueda a través de la variable `NUXT_PUBLIC_SEO_INDEXING` (`true` en producción, `false` en entornos de pruebas previas), respetando además `seo.robots` y `noindex` individual por vista o contenido.
- Resuelve URLs canónicas multi-tenant evitando contenido duplicado entre dominios:
  - Noticias (`type=news`): siempre canónicas en `https://news.laguialinux.com/noticia/{slug}`.
  - Guías (`type=guide`) y Blog (`type=blog`): siempre canónicas en `https://laguialinux.com/guia/{slug}` y `https://laguialinux.com/blog/{slug}`.
- Prerenderiza durante `pnpm generate` los artefactos estáticos `robots.txt`, `sitemap.xml` (con extensión Google News `xmlns:news` para noticias de las últimas 48h y paginación completa de la API V2), `feed.xml` (RSS 2.0), `atom.xml` (Atom 1.0), `{categoria}/feed.xml` granular por cada categoría raíz/subcategoría activa y `kernel-releases.json`.
- Provee los scripts de cron del servidor (`scripts/refresh_static_feeds.mjs` y `scripts/cron_sync.sh`) para actualizar periódicamente en producción —sin servidor Node.js residente— tanto los archivos XML/JSON como las vistas HTML prerenderizadas de ambos portales (`laguialinux.com` y `news.laguialinux.com`).

### Qué NO hace
- NO levanta ni requiere ningún servidor Node.js, Nitro ni PM2 en producción (todos los artefactos resultantes son ficheros estáticos servidos directamente por Nginx).
- NO inventa metadatos ni utiliza imágenes inexistentes: normaliza defensivamente `seo.image` (tanto si la API V2 entrega un string como un objeto `SocialImageResource` `{ url, alt }`) y recurre únicamente a portadas WebP reales verificadas en `public/assets/img/`.

---

## 2. Modelo de datos y tipos

Definido en [`composables/useSeoEngine.ts`](../../composables/useSeoEngine.ts) y [`types/content.ts`](../../types/content.ts):

```typescript
export interface SeoEngineOptions {
  title?: string | null
  ogTitle?: string | null
  description?: string | null
  keywords?: string | string[] | null
  canonicalUrl?: string | null
  imageUrl?: string | { url?: string | null; alt?: string | null } | null
  imageAlt?: string | null
  type?: 'website' | 'article'
  publishedAt?: string | null
  modifiedAt?: string | null
  schemaType?: 'WebSite' | 'TechArticle' | 'NewsArticle' | 'Organization' | 'BreadcrumbList' | 'WebPage' | 'None'
  breadcrumbs?: BreadcrumbItem[]
  techMeta?: TechArticleMeta
  noindex?: boolean
  robotsDirective?: string | null
  twitterCreator?: string | null
  rssAlternateLinks?: RssAlternateLink[]
}
```

---

## 3. Flujos principales

1. **Prerenderizado Estático (`pnpm generate`)**:
   - `nuxt.config.ts` consulta en su hook `prerender:routes` el árbol real de categorías y contenidos de la API V2 usando `NUXT_PUBLIC_API_PLATFORM_SLUG` (`laguialinux` por defecto, con `type=news` cuando `NUXT_PUBLIC_PLATFORM_SLUG=news`), registrando todas las categorías raíz, sus feeds `/{category}/feed.xml` y las rutas de detalle propias del dominio sin disparar peticiones `404` a `/platforms/news/*`.
   - Nitro genera `robots.txt`, `sitemap.xml`, `feed.xml`, `{category}/feed.xml`, `kernel-releases.json` y el HTML estático con metadatos completos para crawlers.
2. **Navegación Dinámica en Cliente (Nginx `try_files ... /200.html`)**:
   - Cuando se publica un nuevo contenido en `api.raupulus.dev` antes de que corra el cron nocturno, Nginx entrega `/200.html`, la SPA consulta en vivo la API V2 y `useSeoEngine` actualiza reactivamente el `<head>` en el navegador.
3. **Sincronización Periódica por Cron en Servidor**:
   - **Modo rápido (`scripts/cron_sync.sh --fast`, cada 15-30 min)**: ejecuta `scripts/refresh_static_feeds.mjs` sobre ambos directorios públicos (`www.laguialinux.com` y `www.news.laguialinux.com`), regenerando con escritura atómica (`tmp` + `rename`) `sitemap.xml`, `feed.xml`, `{category}/feed.xml` y `kernel-releases.json`.
   - **Modo completo (`scripts/cron_sync.sh --full`, nocturno)**: ejecuta el redespliegue estático atómico de ambos portales (`pnpm generate` + cambio de symlink) para que todas las publicaciones nuevas cuenten también con HTML prerenderizado en disco.

---

## 4. Puntos de entrada

- **Composable Vue**: `useSeoEngine(options | () => SeoEngineOptions)`
- **Utilidades de enrutamiento canónico (`utils/contentRouting.ts`)**:
  - `resolveCanonicalContentUrl(item, options?)`
  - `resolveContentHref(item, activePlatformSlug, options?)`
  - `extractPrimaryCategory(item)` y `extractContentTags(item)`
- **Rutas Nitro de generación estática (`server/routes/`)**:
  - `robots.txt.ts`
  - `sitemap.xml.ts`
  - `feed.xml.ts`
  - `atom.xml.ts`
  - `[category]/feed.xml.ts`
  - `kernel-releases.json.ts`
- **Scripts CLI / Cron (`scripts/`)**:
  - `pnpm feeds:refresh` (`node scripts/refresh_static_feeds.mjs --dir ...`)
  - `bash scripts/cron_sync.sh [--fast|--full]`

---

## 5. Dependencias

- **Hacia adentro**:
  - `composables/usePlatform.ts` (`domain`, `slug`, `name`, `seoIndexing`)
  - `utils/contentRouting.ts`
  - API REST V2 (`/platforms/{slug}/categories` y `/platforms/{slug}/contents`) y `https://www.kernel.org/releases.json`
- **Hacia afuera**:
  - Todas las vistas en `pages/**`
  - `components/KernelWatcherWidget.vue` (consume `/kernel-releases.json` con fallback directo a `kernel.org`)

---

## 6. Configuración

| Variable de Entorno | Valor por Defecto | Efecto y Propósito |
| :--- | :--- | :--- |
| `NUXT_PUBLIC_SEO_INDEXING` | `"true"` | Si es `"true"`, emite `index, follow` y `Allow: /` en `robots.txt`. Si es `"false"`, bloquea indexación en staging (`noindex, nofollow` y `Disallow: /`). |
| `NUXT_PUBLIC_PLATFORM_DOMAIN` | `"laguialinux.com"` | Dominio base utilizado para URLs canónicas, `og:url`, `sitemap.xml` y `feed.xml`. |
| `NUXT_PUBLIC_API_PLATFORM_SLUG` | `"laguialinux"` | Slug de plataforma consultado en `/platforms/{slug}` de la API V2 tanto en SSG como en `refresh_static_feeds.mjs` (`--api-platform`). |
| `NUXT_PUBLIC_API_BASE_URL` | `"http://localhost:8000/api/v2"` | Endpoint de la API V2 consultado durante `pnpm generate` y por `refresh_static_feeds.mjs`. |

---

## 7. Trampas conocidas

- **Prohibido crear `public/robots.txt` estático**: Si existe un archivo físico en `public/robots.txt`, Nitro copia `public/` al final de `pnpm generate` y sobrescribe la salida dinámica de `server/routes/robots.txt.ts`, rompiendo el `Sitemap:` específico de `news.laguialinux.com`.
- **Polimorfismo de `seo.image` y `seo.keywords` en API V2**: El endpoint de detalle `?include=seo` puede devolver `seo.image` como objeto `SocialImageResource` (`{ url, width, height, alt }`) o `null`, y `keywords` como `string` o `string[]`. `useSeoEngine` normaliza ambos tipos con `extractImageUrl()` y `normalizeKeywords()` para evitar errores SSR `500`.
- **Subcategorías en `sitemap.xml`**: Las subcategorías en el frontend se filtran como `/categoria/{parentSlug}?subcategoria={subSlug}`, nunca como rutas `/categoria/{subSlug}` independientes, para evitar URLs 404 en el sitemap.

---

## 8. Tests que lo cubren

- [x] `tests/production-audit.mjs` (Suite 3 y Suite 4: validación real sobre `.output/public` en ambos builds `laguialinux` y `news` de `robots.txt`, `sitemap.xml`, `feed.xml`, `atom.xml`, `{category}/feed.xml`, `kernel-releases.json`, `canonical`, OpenGraph, JSON-LD y ausencia de imágenes 404 o `noindex` indebidos).
- [x] `tests/e2e/tier1-features/f66-canonical-seo-meta.mjs`, `f67-json-ld-schemas.mjs`, `f68-rss-feeds-generator.mjs`, `f69-head-autodiscovery-links.mjs` y `f70-xml-sitemaps-news.mjs`.

---

## 9. Pendiente real

- [ ] Activar las dos entradas programadas de `scripts/cron_sync.sh` (`--fast` y `--full`) en el `crontab` del servidor de producción tras el despliegue de la release.

---
> Creado: 2026-12-11 · Última revisión: 2026-12-11
