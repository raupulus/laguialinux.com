# Decisiones Técnicas y Arquitectura (ADR)

Registro de decisiones de diseño técnico, selección de stack y arquitectura real de producción adoptadas en el proyecto.

---

## ADR-01: Framework Base — Nuxt 4 (Vue 3.5) en Modo Generación Estática

- **Contexto**: Se requiere una plataforma web rápida, ligera en servidor y optimizada para SEO técnico (Core Web Vitals, Schema.org JSON-LD, feeds RSS y sitemaps).
- **Decisión**: Utilizar **Nuxt 4 (`^4.6.1`)** con Vue 3.5 y TypeScript estricto compilado mediante `pnpm generate` (preset estático de Nitro).
- **Consecuencias**:
  - Artefactos HTML/CSS/JS puros en `.output/public` sin necesidad de servidor Node.js residente en producción.
  - Hidratación reactiva y revalidación directa en el cliente contra la API V2.

---

## ADR-02: Sistema de Estilos — Tailwind CSS v4 con `@tailwindcss/vite`

- **Contexto**: Tailwind CSS v4 introduce un motor CSS nativo sin necesidad de `tailwind.config.js` ni `postcss.config.js`.
- **Decisión**: Integrar Tailwind v4 mediante `@tailwindcss/vite`, definir los tokens de tema con `@theme` en `assets/css/main.css` y respetar `prefers-reduced-motion: reduce`.
- **Consecuencias**:
  - Compilación rápida en Vite y consistencia visual entre los temas `emerald` (Guías) y `orange` (Noticias).

---

## ADR-03: Iconografía — `@nuxt/icon` con Iconify

- **Contexto**: Se requiere iconografía ligera sin cargar fuentes completas en el bundle de producción.
- **Decisión**: Adoptar `@nuxt/icon` (v2.5+) con colecciones bajo demanda de Iconify (`lucide`, `heroicons`).
- **Consecuencias**:
  - Renderizado SVG limpio únicamente de los iconos utilizados (~16 KB sin comprimir).

---

## ADR-04: Gestión de Estado — Pinia

- **Contexto**: Se requiere un almacén reactivo para navegación global (mega-menú de categorías, recuento dinámico de categorías, modal de búsqueda `Cmd+K` y drawer móvil).
- **Decisión**: Utilizar **Pinia (`@pinia/nuxt`)** con tipado estricto en `stores/navigation.ts`.
- **Consecuencias**:
  - Paridad de hidratación SSR/SSG y sincronización inmediata del contador real de categorías entre `CategoryMenu` y `AppHeader`.

---

## ADR-05: Estrategia Multi-Tenant — Repositorio Único y Doble Despliegue

- **Contexto**: El ecosistema opera dos dominios complementarios que comparten componentes, cliente HTTP y sistema de diseño:
  1. `laguialinux.com` (`NUXT_PUBLIC_PLATFORM_SLUG=laguialinux`, Guías técnicas, Blog y Herramientas).
  2. `news.laguialinux.com` (`NUXT_PUBLIC_PLATFORM_SLUG=news`, Portal de Noticias, Alertas CVE < 72h y Kernel Watcher).
- **Decisión**: Mantener un único repositorio parametrizado al 100% por variables de entorno (`NUXT_PUBLIC_PLATFORM_*`, `NUXT_PUBLIC_THEME_ACCENT`, `NUXT_PUBLIC_FEATURES_*`, `NUXT_PUBLIC_SEO_INDEXING`) que se compila y despliega **dos veces** en directorios independientes.
- **Consecuencias**:
  - Cero duplicación de código entre portales.
  - Enrutamiento canónico cruzado (`utils/contentRouting.ts`) para garantizar que cada pieza tenga un único dominio canónico oficial.

---

## ADR-06: Servidor Web Nginx Estático (Cero Node.js y Cero Apache2) + Carga 100% API V2 + Cron de Sincronización

- **Contexto**: En producción **nunca** existe servidor Node.js activo para este proyecto y **tampoco** se utiliza Apache2. El servidor web real es **Nginx**, mientras que todos los contenidos los provee la API REST V2 (`https://api.raupulus.dev/api/v2`).
- **Decisión**:
  1. Servir ambos builds estáticos directamente con **Nginx** (`deploy/nginx/laguialinux.com.conf` y `deploy/nginx/news.laguialinux.com.conf`) mediante releases atómicas con symlinks (`/var/www/public/www.laguialinux.com` y `/var/www/public/www.news.laguialinux.com`). Eliminar cualquier archivo `.htaccess` o ruta `/api/*` dependiente de un runtime Node.js.
  2. Eliminar todos los datasets mock del código fuente (`sampleContentsData.ts`, `categoriesData.ts`) y consumir el **100% de los datos en vivo desde la API V2** con revalidación cliente `onMounted(() => refresh())`, `ETag`/`304` y resolución dinámica de `platform_id`.
  3. Configurar fallback SPA en Nginx (`try_files $uri $uri/ $uri/index.html /200.html;`) para que cualquier publicación nueva en la API sea accesible al instante sin recompilar.
  4. Ejecutar en el servidor tareas programadas por **cron** (`scripts/cron_sync.sh`):
     - `--fast` (`scripts/refresh_static_feeds.mjs`): actualiza periódicamente de forma atómica `sitemap.xml`, `feed.xml`, `{categoria}/feed.xml` y `kernel-releases.json`.
     - `--full`: regenera cada noche las vistas HTML estáticas prerenderizadas de ambos portales para motores de búsqueda.
- **Consecuencias**:
  - Consumo nulo de RAM/CPU de Node.js residente en el VPS, máxima velocidad de respuesta estática en Nginx y frescura inmediata de contenidos desde la API V2.

---

## ADR-07: Control de Indexación SEO por Entorno y Deduplicación de Rate-Limit en Build

- **Contexto**: El bloqueo `noindex` estaba repartido de forma rígida en 6 archivos, existía un `public/robots.txt` estático que pisaba la ruta dinámica de Nitro, y el prerenderizado masivo de rutas superaba el límite de `300 req/min` de la API V2 (`HTTP 429`).
- **Decisión**:
  1. Centralizar la indexación en `NUXT_PUBLIC_SEO_INDEXING` (`true` por defecto en producción, `false` en staging) gobernando `useSeoEngine.ts`, `nuxt.config.ts` y `server/routes/robots.txt.ts`, eliminando `public/robots.txt`.
  2. Incorporar en `useApiClient.ts` caché de proceso durante `pnpm generate`, deduplicación de peticiones GET concurrentes (`inflightGetRequests`) y backoff automático respetando `Retry-After` ante `HTTP 429`.
- **Consecuencias**:
  - Compilaciones `pnpm generate` de más de 1.100 rutas sin errores `429` ni errores `500` de hidratación SEO, con indexación lista para producción en ambos dominios.

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
