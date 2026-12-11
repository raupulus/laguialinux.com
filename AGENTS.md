# AGENTS.md — Directrices de Desarrollo y Arquitectura: La Guía Linux (Frontend Nuxt)

Bienvenido al repositorio maestro del frontend web de **La Guía Linux** (`laguialinux.com` y `news.laguialinux.com`).

Este documento establece las directrices operativas, arquitectura real de producción, convenciones técnicas, estándares de privacidad y responsabilidades para los agentes de desarrollo que intervienen en esta base de código.

---

## 1. Alcance del Repositorio y Relación con el Ecosistema

Este repositorio alberga la aplicación frontend unificada en **Nuxt 4** para todo el ecosistema web, diseñada exclusivamente como **cliente frontend estático que consume dinámicamente todos sus datos desde la API REST V2 (`https://api.raupulus.dev/api/v2`)**.

### Referencia Histórica de Especificación Funcional (`../old/nueva-apps/`)
- Toda la especificación viva y verificada de la API V2 reside dentro de este propio repositorio en [`docs/apis/api-v2/`](docs/apis/api-v2/README.md).
- Para consultar prototipos HTML originales, especificaciones históricas de módulos (`MOD-00` a `MOD-17`) o las reglas Nginx de redirección del dominio legado `laguialinux.es`, existe la carpeta histórica de referencia en `../old/nueva-apps/` (fuera de este repositorio).

> **Regla de Trabajo**: Este repositorio (`laguialinux.com`) es el único espacio de implementación activo del frontend. Todos los contenidos editoriales, taxonomías, metadatos SEO, destacados, formularios de contacto y suscripciones de newsletter provienen **100% de la API V2**. Queda terminantemente prohibido introducir datasets estáticos o mocks en el código de la aplicación.

---

## 2. Topología de Red y Dominios (Doble Despliegue Estático en Nginx)

El mismo repositorio se compila (`pnpm generate`) y despliega **dos veces** de forma independiente como artefactos estáticos servidos directamente por **Nginx** (sin servidor Node.js, sin PM2 y sin Apache2):

| Host / Dominio | Propósito y Función | Configuración / Despliegue |
| :--- | :--- | :--- |
| **`laguialinux.es`** | **Punto de entrada legado.** VirtualHost Nginx dedicado exclusivamente a emitir redirecciones HTTP 301 permanentes hacia `laguialinux.com` y `news.laguialinux.com`. Ni este frontend ni la API reciben tráfico directo de este dominio. | Capa Nginx externa (`301 Permanent`) |
| **`laguialinux.com`** | **Portal principal (Guías, Blog y Herramientas):** Guías técnicas paso a paso, manuales de comandos, calculadoras interactivas para sysadmins y blog técnico. Consume la API REST V2 bajo la plataforma `laguialinux` (`id: 2`). | `.env.example` / `.env.example.production` + [`deploy/nginx/laguialinux.com.conf`](deploy/nginx/laguialinux.com.conf) |
| **`news.laguialinux.com`** | **Portal de Noticias:** Actualidad sobre GNU/Linux, distribuciones, ciberseguridad, hardware, `KernelWatcherWidget` y `CveAlertBanner` (alertas reales < 72h). Opera en modo visual `news` (`NUXT_PUBLIC_PLATFORM_SLUG=news`) y consume directamente la plataforma `laguialinux` en la API REST V2 (`NUXT_PUBLIC_API_PLATFORM_SLUG=laguialinux`) filtrada por `type=news`, sin emitir peticiones 404 a `/platforms/news/*`. | `.env.news.example` / `.env.news.example.production` + [`deploy/nginx/news.laguialinux.com.conf`](deploy/nginx/news.laguialinux.com.conf) |

---

## 3. Pila Tecnológica y Convenciones

1. **Framework Core**:
   - **Nuxt 4** (`nuxt@^4.6.1`, `vue@^3.5.43`) compilado en modo SSG/estático (`pnpm generate`).
   - Modo estricto activado en TypeScript (`typescript.strict: true`).
2. **Estilos y Diseño**:
   - **Tailwind CSS v4** integrado vía `@tailwindcss/vite`.
   - Variables de diseño y tema centralizadas en `assets/css/main.css` (`@theme`).
   - Paleta oficial:
     - Guías (`laguialinux.com`): Verde Esmeralda/Terminal (`#00FF66`, `#10B981`) sobre fondo pizarra oscuro (`#080C14`, `#0B0F17`).
     - Noticias (`news.laguialinux.com`): Naranja Tech (`#F97316`, `#EA580C`) sobre pizarra oscuro.
   - Fuentes tipográficas: `Plus Jakarta Sans` (titulares), `Inter` (cuerpo de lectura) y `JetBrains Mono` (código y terminal).
3. **Iconografía**:
   - Módulo oficial **`@nuxt/icon`** con colecciones Iconify on-demand (`lucide:*` y `heroicons:*`).
4. **Gestor de Paquetes Obligatorio**:
   - Usar **SIEMPRE `pnpm`** (nunca `npm` ni `yarn`) para cualquier operación (`pnpm install`, `pnpm generate`, `pnpm test`, `pnpm env:guias`, `pnpm env:noticias`).
5. **Gestión de Estado**:
   - **Pinia** (`@pinia/nuxt`, `pinia@4.0.3`) para estado global de navegación (`stores/navigation.ts`: mega-menú con recuento real de categorías desde API, modal de búsqueda `Cmd+K` y drawer móvil).
6. **Arquitectura Multi-Tenant Unificada**:
   - Una única base de código parametrizada al 100% mediante variables de entorno:
     - `NUXT_PUBLIC_PLATFORM_SLUG`: `laguialinux` o `news` (modo visual, tema, dominio y tipo de contenido del portal).
     - `NUXT_PUBLIC_API_PLATFORM_SLUG`: `laguialinux` por defecto en ambos portales (slug consultado en `/platforms/{slug}` de la API V2; desacopla el modo visual `news` de la tabla `platforms` del backend para evitar 404 innecesarios).
     - `NUXT_PUBLIC_PLATFORM_DOMAIN`: `laguialinux.com` o `news.laguialinux.com`.
     - `NUXT_PUBLIC_API_BASE_URL`: `http://localhost:8000/api/v2` (desarrollo) o `https://api.raupulus.dev/api/v2` (producción).
     - `NUXT_PUBLIC_THEME_ACCENT`: `emerald` o `orange`.
     - `NUXT_PUBLIC_SEO_INDEXING`: `true` (producción indexable) o `false` (staging privado).
   - Acceso reactivo en cualquier componente mediante `usePlatform()`.

---

## 4. Reglas Globales de Seguridad, Privacidad y Licenciamiento

### 🔒 Protección Estricta de Datos Personales
- **Correo personal estrictamente prohibido**: NUNCA utilizar bajo ningún concepto ningún correo personal o privado del creador en código, commits, variables de entorno, tests, prompts, metadatos ni documentación.
- **Rutas y datos privados prohibidos**: NUNCA incluir rutas locales de carpetas personales del sistema operativo, IPs privadas ni credenciales en archivos versionados.
- **Correos públicos oficiales autorizados**:
  - **Autor**: `public@raupulus.dev`
  - **Plataforma / Contacto**: `public@laguialinux.com`
- **Metadatos Oficiales del Autor**:
  - **Nombre**: Raúl Caro Pastorino
  - **Nick en redes**: `@raupulus`
  - **Sitio web**: `https://raupulus.dev`

### ⚖️ Licenciamiento Dual Oficial
1. **Software y Código Fuente**: **GNU Affero General Public License v3.0 (GNU AGPLv3)** ([`LICENSE`](./LICENSE)).
2. **Contenido Editorial, Guías y Noticias**: **Creative Commons Atribución-CompartirIgual 4.0 Internacional (CC BY-SA 4.0)** ([`LICENSE-CONTENT.md`](./LICENSE-CONTENT.md)).
3. **Mención Canónica Obligatoria en Pie de Página**:
   `"Código bajo GNU AGPLv3 · Contenidos bajo CC BY-SA 4.0"`

---

## 5. Estructura de Directorios

```text
├── assets/css/main.css         # Estilos globales, tokens @theme Tailwind v4 y prefers-reduced-motion
├── components/                 # Componentes Vue reutilizables (100% alimentados por API V2)
├── composables/                # Lógica de negocio, SEO y cliente HTTP
│   ├── useApiClient.ts         # Cliente tipado API V2 (ETag/304, caché SWR, backoff 429)
│   ├── usePlatform.ts          # Configuración reactiva multi-tenant y flag seoIndexing
│   └── useSeoEngine.ts         # Motor universal SEO, OpenGraph, canónicas y Schema.org JSON-LD
├── deploy/nginx/               # Configuraciones oficiales Nginx para laguialinux.com y news.laguialinux.com
├── docs/                       # Sistema documental oficial del proyecto
│   ├── info/                   # Documentación técnica VIVA (módulos, diseño, componentes, ADRs)
│   ├── apis/api-v2/            # Documentación OFICIAL verificada de la API REST V2
│   ├── future/                 # Iniciativas decididas pero aplazadas
│   └── deploys/                # Guía de despliegue Nginx, GoCD y cron de producción
├── layouts/default.vue         # Layout maestro accesible (skip-link, landmark <main> único)
├── pages/                      # Vistas dinámicas adaptables según plataforma activa
├── public/                     # Activos estáticos (iconos, imágenes WebP; SIN .htaccess ni robots.txt fijo)
├── scripts/                    # Automatización GoCD y cron del servidor
│   ├── generate_env.sh         # Generador de .env en CI/CD
│   ├── deploy.sh               # Build estático dual, release atómica y smoke tests en disco
│   ├── refresh_static_feeds.mjs# Regenerador atómico por cron de sitemap.xml, feeds RSS y kernel JSON
│   └── cron_sync.sh            # Orquestador cron del servidor (--fast XML/JSON y --full SSG dual)
├── server/routes/              # Rutas Nitro prerenderizadas a disco en build (robots, sitemap, feeds, kernel)
├── stores/navigation.ts        # Store Pinia para mega-menú, buscador Cmd+K y drawer móvil
├── tests/                      # Suites automatizadas de auditoría de producción, stress y E2E
│   ├── production-audit.mjs    # Auditoría real sobre .output/public y API V2 local en vivo
│   ├── stress/runner.mjs       # Suite adversarial de concurrencia, caché ETag y AbortSignal (52 tests)
│   └── e2e/runner.mjs          # Suite funcional completa (751 aserciones)
├── types/                      # Interfaces TypeScript estrictas para API V2
├── utils/                      # Enrutamiento canónico, parser Markdown/Editor.js + XSS sanitizer, etc.
├── .env.example                # Plantilla de entorno para laguialinux.com (desarrollo)
├── .env.news.example           # Plantilla de entorno para news.laguialinux.com (desarrollo)
├── .env.example.production     # Plantilla de producción para laguialinux.com
├── .env.news.example.production# Plantilla de producción para news.laguialinux.com
├── nuxt.config.ts              # Configuración central Nuxt, hooks de prerender API V2 y cabeceras
└── package.json                # Scripts y dependencias gestionadas con pnpm
```

---

## 6. Modelo Real de Ejecución en Producción (Nginx + API V2 + Cron)

### Arquitectura sin Servidor Node.js ni Apache2
- **Cero procesos Node.js en producción**: nunca existe un servidor Node.js, Nitro ni PM2 escuchando puertos para este frontend. Tampoco se utiliza Apache2 ni ficheros `.htaccess`.
- **Nginx puro sobre releases estáticas**: Nginx sirve directamente los ficheros generados por `pnpm generate` desde `/var/www/public/www.laguialinux.com` y `/var/www/public/www.news.laguialinux.com` (symlinks atómicos hacia `/var/www/releases/...`).
- **Carga de datos 100% dinámica desde la API V2**: todas las vistas (portadas `HomeGuides.vue` y `HomeNews.vue`, catálogos, categorías, etiquetas, buscador, contadores de cabecera, tendencias, alertas CVE < 72h y lectores de detalle) consultan y revalidan datos **en vivo desde el navegador contra `https://api.raupulus.dev/api/v2`** (`onMounted(() => refresh())`).
- **Rutas nuevas inmediatas vía SPA fallback en Nginx**: `try_files $uri $uri/ $uri/index.html /200.html;` permite que cualquier noticia, guía o post recién publicado en la API sea accesible al instante en su URL limpia sin esperar a un redespliegue.
- **Sincronización periódica mediante Cron en el servidor**:
  1. `scripts/cron_sync.sh --fast` (ejecutado periódicamente por cron, p. ej. cada 20 min) invoca `scripts/refresh_static_feeds.mjs` para actualizar atómicamente en disco `sitemap.xml`, `feed.xml`, `atom.xml`, `{categoria}/feed.xml` y `kernel-releases.json` de ambos dominios directamente desde la API V2 y `kernel.org`.
  2. `scripts/cron_sync.sh --full` (ejecutado por cron nocturno) regenera las vistas estáticas HTML de ambos portales para que crawlers sin ejecución JS reciban también el HTML completo, OpenGraph y JSON-LD de los últimos contenidos publicados.

### Reglas de Consumo de la API V2
- **URL Base en Desarrollo Local**: `http://localhost:8000/api/v2` (instancia local activa para desarrollo y tests reales).
- **URL Base en Producción**: `https://api.raupulus.dev/api/v2` (`NUXT_PUBLIC_API_BASE_URL`).
- **Consumo Tipado**: usar siempre `useApiClient()`, que resuelve dinámicamente el `platform_id` real (`GET /platforms/{slug}`), gestiona `ETag` / `If-None-Match` (`304 Not Modified`), caché SWR cliente de 60s, deduplicación de peticiones en prerenderizado y reintento automático ante `HTTP 429` (`Retry-After`).
- **Canónicas Multi-Dominio**: usar siempre `resolveCanonicalContentUrl()` y `resolveContentHref()` (`utils/contentRouting.ts`) para que las noticias apunten canónicamente a `news.laguialinux.com` y las guías/blog apunten canónicamente a `laguialinux.com`.

---

## 7. Directrices Operativas y Verificación para Agentes

1. **Verificación obligatoria con tests reales**: Tras cualquier cambio, ejecuta `pnpm generate` para ambas plataformas y pasa la suite completa con `pnpm test` (`tests/production-audit.mjs` contra la API local en `http://localhost:8000/api/v2` + `tests/stress/runner.mjs` + `tests/e2e/runner.mjs`).
2. **Cero datos inventados o estáticos**: Nunca introduzcas contadores falsos, visitas de relleno, noticias de muestra, vídeos de ejemplo ni formularios desconectados. Si un campo opcional no viene de la API, ocúltalo limpiamente en la interfaz.
3. **Prohibido recrear `public/robots.txt` o `public/.htaccess`**: `robots.txt` se genera dinámicamente por dominio desde `server/routes/robots.txt.ts` y el servidor web es exclusivamente Nginx (`deploy/nginx/*.conf`).
4. **Control limpio de indexación SEO**: La indexación se controla exclusivamente mediante `NUXT_PUBLIC_SEO_INDEXING=true|false` (`true` en producción; `false` únicamente en entornos previos de staging). Nunca hardcodear `noindex` global en componentes o layouts.
5. **Accesibilidad y Seguridad**: Mantener un único `<main id="main-content">` en `layouts/default.vue`, etiquetas `<label>` y `autocomplete` en todos los formularios, tablas con `<thead><th scope="col">` y sanitización HTML (`sanitizeRichHtml`) en `utils/contentParser.ts`.

---

## 8. Protocolo de Documentación (`docs/`)

### Jerarquía y Fuente de Verdad
1. **Jerarquía**: Código > `docs/info/` > `AGENTS.md` > el resto.
2. `docs/planning/`, `docs/future/` y `docs/auditorias/` **NUNCA** son fuente de verdad del estado actual.
3. Toda discrepancia detectada entre documentación y código se corrige en el **mismo commit** en que se detecta.

### Estructura de `docs/`
- **`docs/info/`**: Documentación técnica VIVA del proyecto.
  - [`README.md`](docs/info/README.md) (índice maestro)
  - [`_MODULE_TEMPLATE.md`](docs/info/_MODULE_TEMPLATE.md) (plantilla para nuevos módulos)
  - [`DESIGN.md`](docs/info/DESIGN.md) (sistema de diseño, paletas y tokens `@theme`)
  - [`COMPONENTS.md`](docs/info/COMPONENTS.md) (catálogo verificado de componentes UI)
  - [`commands.md`](docs/info/commands.md) (comandos de desarrollo, build, cron y tests)
  - [`decisiones-tecnicas.md`](docs/info/decisiones-tecnicas.md) (ADRs de arquitectura)
  - [`apis/api-v2.md`](docs/info/apis/api-v2.md) (cómo integramos la API V2)
  - Módulos vivos:
    - [`platform-core.md`](docs/info/platform-core.md): Configuración multi-tenant (`usePlatform.ts`).
    - [`api-client.md`](docs/info/api-client.md): Cliente tipado API V2 (`useApiClient.ts`).
    - [`navigation-state.md`](docs/info/navigation-state.md): Store Pinia de navegación (`stores/navigation.ts`).
    - [`theme-layout.md`](docs/info/theme-layout.md): Sistema de layout accesible y estilos base (`layouts/default.vue`).
    - [`seo-feeds-cron.md`](docs/info/seo-feeds-cron.md): Motor SEO, canónicas cruzadas, sitemaps, feeds RSS y scripts cron (`useSeoEngine.ts`, `server/routes/`, `scripts/`).
- **`docs/apis/api-v2/`**: Documentación OFICIAL destilada y verificada de la API V2 (`README.md`, `00-fundamentos.md`, `ERRATAS.md`, `LIMITACIONES.md`, dominios y `src/`).
- **`docs/planning/`**: `[NO GIT · EFÍMERO · POR DESARROLLADOR]` Fases `<NN>-<fase>.md`, `dudas/`, `archived/`.
- **`docs/auditorias/`**: `[NO GIT · EFÍMERO · POR DESARROLLADOR]` Informes temporales de auditoría.
- **`docs/future/`**: [`docs/future/README.md`](docs/future/README.md) — Iniciativas decididas pero aplazadas.
- **`docs/deploys/`**: [`docs/deploys/README.md`](docs/deploys/README.md) — Guía de despliegue Nginx, GoCD y cron en producción.

### Reglas Permanentes
1. **Documentar es parte de la tarea**: Ninguna tarea está terminada si su documentación no se actualiza EN EL MISMO COMMIT que el código.
2. **Ciclo de módulos**: Tocas un módulo → actualizas su `.md`. Creas uno → lo creas desde `_MODULE_TEMPLATE.md` y lo indexas en `docs/info/README.md` y en `AGENTS.md`. Eliminas uno → borras su `.md` y lo quitas de TODOS los índices.
3. **Pie de archivo obligatorio**: Todo archivo bajo `docs/` en cualquier subdirectorio termina con:
   ```markdown
   ---
   > Creado: YYYY-MM-DD · Última revisión: YYYY-MM-DD
   ```
   La fecha de creación no se toca nunca; la de revisión se actualiza cuando se modifica el documento.
4. **Checklist en planificaciones**: Toda fase o módulo en planificación empieza con una descripción y termina con un checklist `- [ ]` / `- [x]`.
5. **Lectura dirigida**: Al trabajar en un módulo lees SOLO su `.md`; si tocas frontend añades `DESIGN.md` y `COMPONENTS.md`; si tocas una API de terceros añades `docs/apis/<api>/` en orden (`README.md` → `00-fundamentos.md` + `ERRATAS.md` + `LIMITACIONES.md` → dominio necesario).
6. **Idioma**: Documentación, comentarios y textos de usuario en **español**. Identificadores, nombres de fichero/directorio y mensajes de log en **inglés**.
7. **Atribución**: Nick `@raupulus`, email `public@raupulus.dev`. Sin firmas de agente ni identificadores de IA en commits, PRs ni documentación.
