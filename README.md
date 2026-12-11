# La Guía Linux · Frontend Nuxt 4

Frontend web unificado del ecosistema **La Guía Linux** (`laguialinux.com` y `news.laguialinux.com`), construido sobre **Nuxt 4**, **Vue 3.5**, **Tailwind CSS v4**, **Pinia** y **TypeScript estricto**.

La aplicación se compila como **sitio estático puro (`pnpm generate`) servido por Nginx** (sin procesos Node.js ni Apache2 en producción) y consume **el 100% de sus contenidos, taxonomías, búsquedas, contacto y newsletter dinámicamente desde la API REST V2** (`https://api.raupulus.dev/api/v2`).

---

## 1. Arquitectura Multi-Tenant (Doble Despliegue)

Una **única base de código** se parametriza por variables de entorno y se despliega dos veces en Nginx:

| Portal | Dominio | Plataforma Slug | Tema Visual | Plantilla Desarrollo | Plantilla Producción |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **La Guía Linux** | `laguialinux.com` | `laguialinux` | `emerald` | `.env.example` | `.env.example.production` |
| **La Guía Linux Noticias** | `news.laguialinux.com` | `news` | `orange` | `.env.news.example` | `.env.news.example.production` |

### Alternar entre portales en desarrollo local
```bash
# Configurar entorno para Guías (laguialinux.com)
pnpm env:guias

# Configurar entorno para Noticias (news.laguialinux.com)
pnpm env:noticias
```

---

## 2. Pila Tecnológica

- **Framework**: [Nuxt 4](https://nuxt.com/) (`^4.6.1`) en modo generación estática (`pnpm generate`) + revalidación cliente en vivo
- **Servidor Web en Producción**: **Nginx** ([`deploy/nginx/`](./deploy/nginx/README.md)) con fallback SPA (`try_files $uri $uri/ $uri/index.html /200.html;`)
- **Estilos**: [Tailwind CSS v4](https://tailwindcss.com/) vía `@tailwindcss/vite` (`assets/css/main.css`)
- **Iconos**: [`@nuxt/icon`](https://nuxt.com/modules/icon) (Iconify bajo demanda: `lucide`, `heroicons`)
- **Estado Global**: [Pinia](https://pinia.vuejs.org/) (`stores/navigation.ts`)
- **Cliente API V2**: `useApiClient()` con soporte `ETag` / `304 Not Modified`, caché cliente SWR (60s), deduplicación en prerenderizado y backoff automático ante `HTTP 429`
- **SEO y Cron**: `useSeoEngine()` + actualización periódica por cron en servidor (`scripts/cron_sync.sh` y `scripts/refresh_static_feeds.mjs`)

---

## 3. Estructura de Directorios

```text
├── assets/         # Estilos globales (main.css con @theme Tailwind v4)
├── components/     # Componentes Vue modulares alimentados por la API V2
├── composables/    # usePlatform, useApiClient y useSeoEngine
├── deploy/nginx/   # VirtualHosts Nginx para laguialinux.com y news.laguialinux.com
├── docs/           # Documentación viva (info/), contratos API V2 (apis/) y despliegues (deploys/)
├── layouts/        # Layout accesible con skip-link y landmark <main> único
├── pages/          # Vistas dinámicas multi-tenant
├── public/         # Activos estáticos e imágenes WebP verificadas
├── scripts/        # Scripts de CI/CD (GoCD) y sincronización cron (sitemap, RSS, kernel, SSG)
├── server/routes/  # Generadores estáticos en build (robots.txt, sitemap.xml, feed.xml, atom.xml, kernel JSON)
├── stores/         # Stores de Pinia (navigation.ts)
├── tests/          # Auditoría real (production-audit.mjs), stress (52 tests) y E2E (751 tests)
├── types/          # Interfaces TypeScript estrictas de la API V2
└── utils/          # Enrutamiento canónico, parser Markdown/Editor.js + XSS sanitizer y utilidades
```

---

## 4. Desarrollo, Compilación Estática y Tests

```bash
# Instalar dependencias
pnpm install

# Iniciar servidor de desarrollo (conectado a http://localhost:8000/api/v2)
pnpm dev

# Generar build estático de producción en .output/public
pnpm generate

# Refrescar únicamente sitemap.xml, feed.xml, atom.xml, feeds por categoría y kernel-releases.json contra la API V2
pnpm feeds:refresh

# Ejecutar suite completa de auditoría de producción + 52 stress tests + 751 tests E2E
pnpm test
```

---

## 5. Licenciamiento Dual

- **Código y Software**: [GNU Affero General Public License v3.0 (GNU AGPLv3)](./LICENSE)
- **Contenidos Editoriales**: [Creative Commons Atribución-CompartirIgual 4.0 Internacional (CC BY-SA 4.0)](./LICENSE-CONTENT.md)

*Mención canónica: "Código bajo GNU AGPLv3 · Contenidos bajo CC BY-SA 4.0"*

---

## 6. Documentación Técnica

- **Directrices de arquitectura y reglas para agentes**: [`AGENTS.md`](./AGENTS.md)
- **Índice de documentación técnica viva**: [`docs/info/README.md`](./docs/info/README.md)
- **Contratos verificados de la API REST V2**: [`docs/apis/api-v2/README.md`](./docs/apis/api-v2/README.md)
- **Guía de despliegue Nginx, GoCD y Cron**: [`docs/deploys/README.md`](./docs/deploys/README.md)
