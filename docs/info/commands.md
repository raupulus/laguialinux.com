# Comandos del Repositorio

Comandos y scripts oficiales para el desarrollo, generación estática, actualización cron de sitemaps/feeds y verificación automatizada del proyecto frontend Nuxt.

---

## 1. Gestor de paquetes obligatorio

El gestor de paquetes obligatorio del proyecto es **`pnpm`** (v10+). Nunca utilizar `npm` ni `yarn`.

---

## 2. Scripts definidos en `package.json`

| Comando | Script subyacente | Propósito y Descripción |
| :--- | :--- | :--- |
| `pnpm dev` | `nuxt dev` | Inicia el servidor de desarrollo local con HMR en `http://localhost:3000` conectado a la API local (`http://localhost:8000/api/v2`). |
| `pnpm generate` | `nuxt generate` | Genera el sitio 100% estático en `.output/public/` listo para servir con Nginx (incluyendo páginas prerenderizadas de la API V2, `robots.txt`, `sitemap.xml`, `feed.xml`, `atom.xml`, `{category}/feed.xml` y `kernel-releases.json`). |
| `pnpm build` | `nuxt build` | Compila el proyecto verificando bundles cliente/servidor y TypeScript. |
| `pnpm preview` | `nuxt preview` | Sirve localmente el contenido compilado en `.output/` para inspección previa. |
| `pnpm postinstall` | `nuxt prepare` | Sincroniza tipos autogenerados de Nuxt (`.nuxt/tsconfig.json`). |
| `pnpm env:guias` | `test -f .env-guias && cp .env-guias .env \|\| cp .env-guias.example .env` | Configura `.env` para el portal **La Guía Linux** (`laguialinux.com`). |
| `pnpm env:noticias` | `test -f .env-noticias && cp .env-noticias .env \|\| cp .env-noticias.example .env` | Configura `.env` para **Noticias La Guía Linux** (`news.laguialinux.com`). |
| `pnpm feeds:refresh` | `node scripts/refresh_static_feeds.mjs` | Regenera atómicamente en disco `sitemap.xml`, `feed.xml`, `atom.xml`, `{category}/feed.xml` y `kernel-releases.json` consultando la API V2 y `kernel.org`. |
| `pnpm test` | `node tests/production-audit.mjs && node tests/stress/runner.mjs && node tests/e2e/runner.mjs` | Ejecuta la auditoría integral de producción sobre `.output/public` + las 52 pruebas adversariales de `useApiClient` + las 751 aserciones E2E. |
| `pnpm test:audit` | `node tests/production-audit.mjs` | Audita higiene de código, privacidad, ausencia de mocks, sanitización XSS, Nginx, scripts CI/CD, API V2 en vivo y artefactos estáticos prerenderizados. |
| `pnpm test:stress` | `node tests/stress/runner.mjs` | Ejecuta las 3 suites adversariales de `useApiClient` (52 pruebas de concurrencia, caché ETag/304, cuota y `AbortSignal`). |
| `pnpm test:e2e` | `node tests/e2e/runner.mjs` | Ejecuta las suites funcionales E2E (751 aserciones). |

---

## 3. Scripts de Despliegue y Cron en Servidor (`scripts/`)

| Script | Uso | Propósito |
| :--- | :--- | :--- |
| `bash scripts/generate_env.sh` | Pipeline GoCD | Genera `.env` de producción seleccionando la plantilla de `laguialinux` o `news` según `NUXT_PUBLIC_PLATFORM_SLUG` / `PATHNAME`. |
| `bash scripts/deploy.sh` | Pipeline GoCD | Ejecuta `pnpm generate`, refresca feeds, publica release atómica por symlink en `/var/www/public/${PATHNAME}` y ejecuta smoke tests en disco con rollback automático. |
| `bash scripts/cron_sync.sh --fast` | Cron cada 20 min | Actualiza atómicamente `sitemap.xml`, `feed.xml`, `{categoria}/feed.xml` y `kernel-releases.json` en ambos dominios sin recompilar toda la aplicación. |
| `bash scripts/cron_sync.sh --full` | Cron nocturno | Ejecuta regeneración estática completa (`pnpm generate` + `deploy.sh`) bajo bloqueo `flock` para ambos dominios. |

---

## 4. Comandos de utilidad Nuxt / Nuxi

| Comando | Propósito |
| :--- | :--- |
| `pnpm nuxi typecheck` | Ejecuta la verificación estricta de TypeScript (`vue-tsc`). |
| `pnpm nuxi cleanup` | Limpia las carpetas temporales de compilación y caché (`.nuxt`, `.output`, `.nitro`). |

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
