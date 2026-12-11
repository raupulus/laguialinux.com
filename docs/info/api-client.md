# Módulo: Cliente API REST V2 (`api-client`)

> **Ruta del código**: [`composables/useApiClient.ts`](../../composables/useApiClient.ts), [`utils/asyncDataFallback.ts`](../../utils/asyncDataFallback.ts)  
> **Estado**: `Activo`

---

## 1. Qué hace y qué NO hace

### Qué hace
- Provee métodos fuertemente tipados para consultar todos los endpoints públicos de la API REST V2 (`/api/v2`) tanto en cliente como durante la generación estática (`pnpm generate`).
- Resuelve dinámicamente el `platform_id` numérico real (`resolvePlatformId()`) consultando y cacheando `GET /platforms/{slug}` (evitando IDs hardcodeados al enviar contacto o suscripciones a newsletter).
- Implementa validación condicional `ETag` / `If-None-Match` con soporte `HTTP 304 Not Modified` y caché cliente SWR (memoria + `sessionStorage`, TTL 60s).
- Durante el proceso de compilación SSR/SSG (`import.meta.server`), mantiene caché en memoria (`serverProcessGetCache`, TTL 5 min), deduplica peticiones GET concurrentes (`inflightGetRequests`) y reintenta automáticamente ante `HTTP 429` respetando la cabecera `Retry-After` para no saturar el límite de `300 req/min` de la API V2.
- Desacopla el modo visual del portal (`platformSlug`: `laguialinux` o `news`) del slug de plataforma en la API V2 (`apiPlatformSlug`, por defecto `laguialinux`): en `news.laguialinux.com` consulta directamente `/platforms/laguialinux/...` e inyecta automáticamente `type=news` en `getContents()`, `getCategories()` y `getTags()`, logrando **0 peticiones `404` a `/platforms/news/*`** en producción, SSG y cron (y preparando la recepción inmediata de contadores filtrados por tipo cuando el backend los soporte).
- Normaliza cualquier fallo HTTP o de red en instancias tipadas `ApiError`.
- Preserva de forma resiliente los payloads prerenderizados/hidratados (`nuxtApp.payload.data`, `nuxtApp.static.data` desde `_payload.json` y almacén de instantáneas `WeakMap` frente a `purgeCachedData`) mediante [`utils/asyncDataFallback.ts`](../../utils/asyncDataFallback.ts) (`waitForHydrationComplete`, `rememberPreservedAsyncData`, `resolveAsyncDataErrorFallback`) cuando la revalidación en cliente (`onMounted -> refresh()`) sufre errores transitorios de red, CORS (`status === 0`), `429` o `5xx` (`status !== 404`), limpiando el recurso y emitiendo `404` exclusivamente cuando la API confirma `HTTP 404`.

### Qué NO hace
- NO contiene ni utiliza datasets estáticos ni mocks de respaldo.
- NO gestiona sesiones privadas de administración (consume exclusivamente la API pública V2).

---

## 2. Modelo de datos y tipos

Importa interfaces desde [`types/index.ts`](../../types/index.ts):

```typescript
export interface ApiResponse<T> {
  success: boolean
  message: string
  data: T
  errors?: Record<string, string[]>
}

export interface ApiPaginatedResponse<T> extends ApiResponse<T[]> {
  meta: ApiPaginationMeta
}
```

---

## 3. Flujos principales

1. **Lectura con revalidación cliente (`onMounted(() => refresh())`)**:
   - `waitForHydrationComplete(nuxtApp)` aguarda la resolución de `<Suspense>` (`app:suspense:resolve`, `nuxtApp.isHydrating === false`) antes de disparar `refresh()` en `onMounted`, evitando el cortocircuito interno de Nuxt 4 durante la hidratación inicial.
   - Si existe entrada fresca (< 60s) en caché SWR y no se fuerza `skipCache`, devuelve instantáneamente el payload cacheado.
   - Si existe `ETag` previo, envía `If-None-Match` y ante `304 Not Modified` renueva el TTL reutilizando el payload sin transferir cuerpo (y si el navegador recibe `304` sin cuerpo en `sessionStorage`, `isUnmodifiedEmptyResponse()` conserva el payload hidratado de `useAsyncData`).
   - `rememberPreservedAsyncData()` mantiene una instantánea por clave en un `WeakMap` ligado a `nuxtApp` para resistir la limpieza `purgeCachedData` al alternar filtros o paginación sin conexión.
   - Si la petición en cliente falla por red/CORS/`429`/`5xx`, `resolveAsyncDataErrorFallback()` devuelve el payload hidratado válido asociado a esa misma clave evitando páginas en blanco o falsos `404`; solo un `HTTP 404` real purga el payload (`purgePreservedAsyncData()`) y muestra la vista `404`.
2. **Prerenderizado estático masivo (`pnpm generate`)**:
   - Peticiones repetidas a `/categories`, `/tags`, `/platforms/{slug}` o listados durante el prerenderizado de >1.100 rutas reutilizan `serverProcessGetCache` y `inflightGetRequests`, reduciendo drásticamente el volumen de llamadas HTTP contra la API V2.
3. **Mutaciones (`postContact`, `postNewsletterSubscription`)**:
   - `postNewsletterSubscription` resuelve automáticamente `platform_id` mediante `resolvePlatformId()` si no se pasa explícitamente e incluye `privacy_accepted: true` requerido por el FormRequest del backend V2.

---

## 4. Puntos de entrada

- `getPlatformInfo(options?)`
- `resolvePlatformId(platformSlug?)`
- `getCategories(options?)`
- `getTags(options?)`
- `getContents(params?, options?)`
- `getHighlights(params?, options?)`
- `getContentBySlug(slug, opts?, options?)`
- `getContentPage(slug, pageOrderOrSlug, opts?, options?)`
- `postContact(payload, options?)`
- `postNewsletterSubscription(payload, options?)`
- `confirmNewsletter(token, options?)`
- `resendNewsletterVerification(email, options?)`
- `unsubscribeNewsletter(token, options?)`
- `clearCache(prefix?)`

---

## 5. Dependencias

- **Hacia adentro**:
  - `composables/usePlatform.ts`
  - `types/` (`api.ts`, `platform.ts`, `category.ts`, `tag.ts`, `content.ts`)
- **Hacia afuera**:
  - Todas las páginas (`pages/**`) y componentes con datos dinámicos (`CategoryMenu`, `SearchModal`, `CveAlertBanner`, `AppFooter`, `HomeGuides`, `HomeNews`).

---

## 6. Configuración

- `NUXT_PUBLIC_API_BASE_URL` (`http://localhost:8000/api/v2` en desarrollo; `https://api.raupulus.dev/api/v2` en producción).
- `NUXT_PUBLIC_PLATFORM_SLUG` (`laguialinux` o `news`, modo visual del portal).
- `NUXT_PUBLIC_API_PLATFORM_SLUG` (`laguialinux` por defecto en ambos portales; slug consultado en `/platforms/{slug}`).

---

## 7. Trampas conocidas

- En producción (estático sobre Nginx), las peticiones cliente salen directamente del navegador hacia `https://api.raupulus.dev/api/v2`, por lo que ambos orígenes (`https://laguialinux.com` y `https://news.laguialinux.com`) deben mantenerse habilitados en la política CORS del backend Laravel.

---

## 8. Tests que lo cubren

- [x] `tests/production-audit.mjs` (Suite 3: verificación en vivo contra `http://localhost:8000/api/v2` de plataformas reales `id=2`/`id=5`, paginación >100 ítems, `ETag` -> `304 Not Modified`, validación `POST /newsletter/subscriptions` con `privacy_accepted` y detalle con bloques Editor.js/taxonomías).
- [x] `tests/stress/runner.mjs` (`api-client-stress.mjs`, `adversarial-edge-cases.mjs`, `challenger-deep-stress.mjs`: 52 pruebas adversariales de ETag/304, cuota `sessionStorage`, aislamiento multi-tenant y `AbortSignal`).
- [x] `tests/e2e/tier1-features/f06-api-client-etag-304-swr.mjs` a `f11-api-client-endpoints.mjs`.

---

## 9. Pendiente real

- Ninguno bloqueante en el estado actual.

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
