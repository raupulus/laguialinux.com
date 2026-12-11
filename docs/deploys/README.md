# Guías de Despliegue en Producción (`docs/deploys/`)

Guía oficial para el despliegue dual del frontend estático Nuxt (`laguialinux.com` y `news.laguialinux.com`) sobre **Nginx**, sincronización periódica por **Cron** y consumo 100% dinámico de la **API REST V2** (`https://api.raupulus.dev/api/v2`).

---

## 1. Arquitectura Real de Producción (Nginx Estático + API V2 + Cron)

El frontend opera exclusivamente como **artefactos estáticos generados con `pnpm generate` y servidos directamente por Nginx**.

- **Cero servidor Node.js en producción**: no existe ningún proceso Node.js, Nitro, PM2 ni contenedor backend corriendo para este frontend.
- **Cero Apache2**: no se utiliza Apache2 ni archivos `.htaccess`. Las configuraciones oficiales del servidor web residen en [`deploy/nginx/`](../../deploy/nginx/README.md).
- **Doble despliegue desde un mismo repositorio**: el pipeline compila y publica dos releases independientes mediante symlinks atómicos:
  1. **Portal Principal (`laguialinux.com`)** → plataforma `laguialinux`.
  2. **Portal de Noticias (`news.laguialinux.com`)** → plataforma `news`.
- **Consumo 100% dinámico en cliente**: todas las portadas, listados, categorías, etiquetas, buscador, alertas CVE (< 72h) y lectores de detalle revalidan datos en vivo desde el navegador contra `https://api.raupulus.dev/api/v2` (`ETag` / `304 Not Modified` + caché SWR de 60s).
- **Rutas nuevas sin esperar redespliegue**: Nginx resuelve rutas dinámicas nuevas mediante `try_files $uri $uri/ $uri/index.html /200.html;`, entregando el shell SPA `/200.html` que carga inmediatamente el artículo desde la API V2.

```text
[Cliente Web / Motores de Búsqueda]
                 │
                 ▼
         [Servidor Nginx]
 ├── laguialinux.com       ──► /var/www/public/www.laguialinux.com
 │                             (symlink atómico ──► /var/www/releases/www.laguialinux.com_YYYYMMDD_HHMMSS)
 ├── news.laguialinux.com  ──► /var/www/public/www.news.laguialinux.com
 │                             (symlink atómico ──► /var/www/releases/www.news.laguialinux.com_YYYYMMDD_HHMMSS)
 └── laguialinux.es        ──► VirtualHost Nginx dedicado a redirecciones 301 permanentes
```

---

## 2. Variables de Entorno de Producción

Las plantillas canónicas de producción están versionadas en [`.env.example.production`](../../.env.example.production) y [`.env.news.example.production`](../../.env.news.example.production).

### 2.1. Portal Principal (`laguialinux.com`)
```ini
NODE_ENV=production
PATHNAME=www.laguialinux.com
NUXT_PUBLIC_PLATFORM_SLUG=laguialinux
NUXT_PUBLIC_API_PLATFORM_SLUG=laguialinux
NUXT_PUBLIC_PLATFORM_DOMAIN=laguialinux.com
NUXT_PUBLIC_PLATFORM_NAME="La Guía Linux"
NUXT_PUBLIC_PLATFORM_TAGLINE="Portal de Guías, Tutoriales y Referencia Técnica de GNU/Linux"
NUXT_PUBLIC_THEME_ACCENT=emerald
NUXT_PUBLIC_API_BASE_URL=https://api.raupulus.dev/api/v2
NUXT_PUBLIC_SEO_INDEXING=true
NUXT_PUBLIC_FEATURES_TOOLS=true
NUXT_PUBLIC_FEATURES_CVE_ALERTS=false
NUXT_PUBLIC_FEATURES_KERNEL_WATCHER=false
NUXT_PUBLIC_ADSENSE_CLIENT_ID=""
```

### 2.2. Portal de Noticias (`news.laguialinux.com`)
```ini
NODE_ENV=production
PATHNAME=www.news.laguialinux.com
NUXT_PUBLIC_PLATFORM_SLUG=news
NUXT_PUBLIC_API_PLATFORM_SLUG=laguialinux
NUXT_PUBLIC_PLATFORM_DOMAIN=news.laguialinux.com
NUXT_PUBLIC_PLATFORM_NAME="Noticias La Guía Linux"
NUXT_PUBLIC_PLATFORM_TAGLINE="Actualidad, Distribuciones, Ciberseguridad y Open Source"
NUXT_PUBLIC_THEME_ACCENT=orange
NUXT_PUBLIC_API_BASE_URL=https://api.raupulus.dev/api/v2
NUXT_PUBLIC_SEO_INDEXING=true
NUXT_PUBLIC_FEATURES_TOOLS=false
NUXT_PUBLIC_FEATURES_CVE_ALERTS=true
NUXT_PUBLIC_FEATURES_KERNEL_WATCHER=true
NUXT_PUBLIC_ADSENSE_CLIENT_ID=""
```

> **Control de indexación SEO (`NUXT_PUBLIC_SEO_INDEXING`)**: En producción debe permanecer en `true` para emitir `index, follow`, `Allow: /` en `robots.txt` y enlazar `sitemap.xml`. Solo debe ponerse en `false` en entornos privados de staging.

---

## 3. Configuración de Nginx (`deploy/nginx/`)

Los VirtualHosts listos para producción se encuentran en:
- [`deploy/nginx/laguialinux.com.conf`](../../deploy/nginx/laguialinux.com.conf)
- [`deploy/nginx/news.laguialinux.com.conf`](../../deploy/nginx/news.laguialinux.com.conf)
- Documentación detallada de instalación Nginx: [`deploy/nginx/README.md`](../../deploy/nginx/README.md)

Características clave incluidas en ambos bloques `server`:
1. **Fallback SPA sin 404 para artículos nuevos**: `try_files $uri $uri/ $uri/index.html /200.html;` en `location /`, manteniendo `=404` estricto para activos estáticos inexistentes (`/_nuxt/`, `/assets/`, extensiones multimedia).
2. **Página de error personalizada**: `error_page 404 /404.html;`.
3. **Política de caché y seguridad diferenciada**:
   - Cabeceras de seguridad (`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) repetidas explícitamente en cada bloque `location` que define `add_header` (evitando la anulación de herencia propia de Nginx).
   - `/_nuxt/*` (con hash de compilación): `Cache-Control: public, max-age=31536000, immutable`.
   - `*.html`: `Cache-Control: public, max-age=0, must-revalidate`.
   - `sitemap.xml`, `feed.xml`, `atom.xml`, `*/feed.xml`, `robots.txt`, `kernel-releases.json`: `Cache-Control: public, max-age=300, must-revalidate` para servir rápidamente las actualizaciones del cron.
4. **Redirecciones legacy SEO (301)**: redirecciones de rutas históricas de WordPress/Jekyll (`/category/*`, `/tag/*`, `/feed/`) hacia sus equivalentes limpios en Nuxt.

---

## 4. Pipeline de Despliegue Atómico (GoCD / CLI)

Los scripts de despliegue automatizado se ubican en `scripts/`:

1. **`scripts/generate_env.sh`**:
   - Selecciona automáticamente `.env.news.example.production` cuando `NUXT_PUBLIC_PLATFORM_SLUG=news` (o `PATHNAME` contiene `news`) y `.env.example.production` para el portal principal.
   - Sobrescribe las claves definidas en el entorno del agente GoCD y genera `.env`.
2. **`scripts/deploy.sh`**:
   - Instala dependencias (`pnpm install --frozen-lockfile`) y genera el sitio estático (`NODE_ENV=production pnpm generate`), incluyendo `sitemap.xml`, `feed.xml`, `atom.xml`, `{category}/feed.xml`, `robots.txt` y `kernel-releases.json`.
   - Sincroniza `.output/public/` hacia `/var/www/releases/${PATHNAME}_${TIMESTAMP}` y conmuta atómicamente el symlink `/var/www/public/${PATHNAME}`.
   - Ejecuta **smoke tests reales en disco** verificando `index.html`, `200.html`, `404.html`, `robots.txt`, `sitemap.xml`, `feed.xml`, `atom.xml`, ausencia de `.htaccess`, ausencia de `noindex` cuando `NUXT_PUBLIC_SEO_INDEXING=true` y presencia de bundles en `_nuxt/`.
   - Ejecuta **rollback automático** al symlink previo si falla cualquier verificación y conserva las últimas 5 releases.

---

## 5. Cron del Servidor: Actualización de Sitemaps, Feeds RSS, Kernel JSON y Vistas Estáticas

Para mantener perfectamente sincronizado el SEO para motores de búsqueda sin servidor Node.js residente, el repositorio incluye dos herramientas complementarias gobernadas por `scripts/cron_sync.sh`:

### 5.1. Refresco Rápido XML/JSON (`--fast`, recomendado cada 20 minutos)
Ejecuta `scripts/refresh_static_feeds.mjs` directamente sobre los directorios activos de ambos portales (`/var/www/public/www.laguialinux.com` y `/var/www/public/www.news.laguialinux.com`), paginando toda la API V2 con soporte `Retry-After` y escribiendo de forma atómica (`tmp` + `rename`):
- `sitemap.xml` (con extensión `<news:news>` para noticias de las últimas 48h).
- `feed.xml` (RSS 2.0 principal del portal) y `atom.xml` (Atom 1.0 principal del portal).
- `{categoria}/feed.xml` (feeds RSS 2.0 granulares de cada categoría raíz y subcategorías activas).
- `kernel-releases.json` (snapshot actualizado desde `kernel.org` para `KernelWatcherWidget` en `news`).

### 5.2. Regeneración Completa de Vistas Prerenderizadas (`--full`, recomendado cada noche)
Recompila ambos portales (`pnpm generate` + `deploy.sh`) bajo bloqueo `flock` para que todas las guías, entradas de blog y noticias publicadas durante el día dispongan también de su archivo HTML estático individual con OpenGraph y Schema.org JSON-LD prerenderizado en disco.

### 5.3. Configuración recomendada en `/etc/cron.d/laguialinux-frontend`
```cron
# Actualizar sitemap.xml, feed.xml, {categoria}/feed.xml y kernel-releases.json cada 20 minutos
*/20 * * * * www-data REPO_DIR=/opt/laguialinux-frontend API_BASE_URL=https://api.raupulus.dev/api/v2 /bin/bash /opt/laguialinux-frontend/scripts/cron_sync.sh --fast >> /var/log/laguialinux-cron.log 2>&1

# Regenerar vistas HTML estáticas prerenderizadas de ambos portales cada noche a las 03:15
15 3 * * * www-data REPO_DIR=/opt/laguialinux-frontend API_BASE_URL=https://api.raupulus.dev/api/v2 /bin/bash /opt/laguialinux-frontend/scripts/cron_sync.sh --full >> /var/log/laguialinux-cron.log 2>&1
```

---

## 6. Verificación Pre/Post-Despliegue

Antes de dar por válida cualquier release o cambio en el frontend, ejecutar contra la API V2:

```bash
# Auditoría completa sobre el build estático + 751 tests E2E
pnpm test
```

En producción, tras activar Nginx y el cron:
1. Comprobar `https://laguialinux.com/robots.txt` y `https://news.laguialinux.com/robots.txt` (`Allow: /` y `Sitemap:` apuntando a su propio dominio).
2. Comprobar `https://laguialinux.com/sitemap.xml` y `https://news.laguialinux.com/sitemap.xml` (código `200`, entradas dinámicas de la API V2).
3. Comprobar una URL inexistente de prueba de artículo nuevo o navegación directa para confirmar que Nginx sirve `/200.html` en rutas SPA y `/404.html` con HTTP `404` en activos estáticos inexistentes.

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
