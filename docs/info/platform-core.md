# Módulo: Núcleo de Plataforma Multi-Tenant (`platform-core`)

> **Ruta del código**: [`composables/usePlatform.ts`](../../composables/usePlatform.ts)  
> **Estado**: `Activo`

---

## 1. Qué hace y qué NO hace

### Qué hace
- Extrae y computa de forma reactiva la configuración de la plataforma activa a partir de `useRuntimeConfig().public`.
- Provee los flags computados `isGuides` y `isNews` para bifurcar plantillas, canónicas y acentos visuales entre `laguialinux.com` y `news.laguialinux.com`.
- Desacopla el modo visual del portal (`slug`: `laguialinux` o `news`) del slug de plataforma consultado en la API V2 (`apiPlatformSlug`, por defecto `laguialinux`), evitando peticiones `404` a `/platforms/news/*` cuando toda la taxonomía y noticias residen bajo `laguialinux` (`type=news`).
- Expone el flag `seoIndexing` (`NUXT_PUBLIC_SEO_INDEXING`) que gobierna si el despliegue permite indexación por motores de búsqueda (`true` en producción, `false` en staging).
- Centraliza los flags de características por portal (`tools`, `cveAlerts`, `kernelWatcher`).

### Qué NO hace
- NO realiza peticiones de red ni llamadas a la API (delegado en `useApiClient`).
- NO almacena estado mutable ni persistente de usuario (delegado en Pinia).

---

## 2. Modelo de datos y tipos

Definido en [`types/platform.ts`](../../types/platform.ts):

```typescript
export interface PlatformConfig {
  slug: string
  apiPlatformSlug: string
  domain: string
  name: string
  tagline: string
  apiBaseUrl: string
  themeAccent: string
  seoIndexing: boolean
  features: {
    tools: boolean
    cveAlerts: boolean
    kernelWatcher: boolean
  }
}
```

---

## 3. Flujos principales

1. **Lectura reactiva en SSG y Cliente**: Se invoca `usePlatform()` en componentes, páginas o composables (`useApiClient`, `useSeoEngine`) leyendo los valores compilados de `runtimeConfig.public`.
2. **Bifurcación de portal**: `isGuides` (`slug === 'laguialinux'`) e `isNews` (`slug === 'news'`) seleccionan portada (`HomeGuides` vs `HomeNews`), paleta (`emerald` vs `orange`) e isotipos verificados.

---

## 4. Puntos de entrada

- `usePlatform()`:
  - `platform: ComputedRef<PlatformConfig>`
  - `isGuides: ComputedRef<boolean>`
  - `isNews: ComputedRef<boolean>`

---

## 5. Dependencias

- **Hacia adentro**:
  - `types/platform.ts`
  - `nuxt/app` (`useRuntimeConfig`)
- **Hacia afuera**:
  - `composables/useApiClient.ts`
  - `composables/useSeoEngine.ts`
  - `layouts/default.vue`, `error.vue`, `components/**` y `pages/**`

---

## 6. Configuración

| Variable de Entorno | Valor por Defecto | Efecto y Propósito |
| :--- | :--- | :--- |
| `NUXT_PUBLIC_PLATFORM_SLUG` | `"laguialinux"` | Modo visual y dominio del portal (`laguialinux` o `news`). |
| `NUXT_PUBLIC_API_PLATFORM_SLUG` | `"laguialinux"` | Slug real de plataforma consultado en `/platforms/{slug}` de la API V2 (en ambos portales es `laguialinux`; el portal `news` filtra automáticamente con `type=news`). |
| `NUXT_PUBLIC_PLATFORM_DOMAIN` | `"laguialinux.com"` | Dominio público canónico del despliegue. |
| `NUXT_PUBLIC_PLATFORM_NAME` | `"La Guía Linux"` | Nombre visible en cabeceras, pie y metadatos SEO. |
| `NUXT_PUBLIC_PLATFORM_TAGLINE` | `"Portal de Guías..."` | Eslogan y descripción base del portal. |
| `NUXT_PUBLIC_THEME_ACCENT` | `"emerald"` | Acento visual primario (`emerald` para guías, `orange` para noticias). |
| `NUXT_PUBLIC_API_BASE_URL` | `"http://localhost:8000/api/v2"` | URL base absoluta de la API REST V2 (`https://api.raupulus.dev/api/v2` en producción). |
| `NUXT_PUBLIC_SEO_INDEXING` | `"true"` | Controla `index, follow` + `Allow: /` (`true`) frente a `noindex` en entornos previos (`false`). |
| `NUXT_PUBLIC_FEATURES_TOOLS` | `"true"` | Activa el catálogo de herramientas sysadmin (`/herramientas`). |
| `NUXT_PUBLIC_FEATURES_CVE_ALERTS`| `"false"` | Activa `CveAlertBanner` (< 72h) en el portal de noticias. |
| `NUXT_PUBLIC_FEATURES_KERNEL_WATCHER` | `"false"` | Activa `KernelWatcherWidget` en el portal de noticias. |

---

## 7. Trampas conocidas

- Al ser un build estático (`pnpm generate`), las variables `NUXT_PUBLIC_*` quedan embebidas en el bundle de cada despliegue (`www.laguialinux.com` vs `www.news.laguialinux.com`). Si se modifica `.env` en local, debe reiniciarse `pnpm dev` o ejecutarse `pnpm env:guias` / `pnpm env:noticias`.

---

## 8. Tests que lo cubren

- [x] `tests/production-audit.mjs` (verificación de builds duales `laguialinux` y `news`, dominios canónicos y flag `NUXT_PUBLIC_SEO_INDEXING`).
- [x] `tests/e2e/tier1-features/f02-multitenant-env-config.mjs`.

---

## 9. Pendiente real

- Ninguno bloqueante en el estado actual.

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
