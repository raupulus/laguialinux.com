# Integración Frontend con API REST V2

Cómo consume el frontend Nuxt de La Guía Linux la API REST V2 (`/api/v2`).

> Para la especificación técnica oficial destilada de los endpoints del backend, consultar [Documentación API V2](../../apis/api-v2/README.md).

---

## 1. Responsabilidad y Arquitectura de Integración

- **Cliente HTTP Centralizado**: Toda interacción con la API se realiza a través del composable [`useApiClient`](../api-client.md).
- **Resolución Desacoplada de Plataforma API**: Las peticiones de lectura usan `apiPlatformSlug` (`NUXT_PUBLIC_API_PLATFORM_SLUG`, por defecto `laguialinux` en ambos portales) definido en [`usePlatform`](../platform-core.md), mientras que las peticiones de newsletter (`POST /newsletter/subscriptions` y `POST /newsletter/subscriptions/verification`) resuelven dinámicamente el `platform_id` numérico real consultando y cacheando `GET /platforms/{apiPlatformSlug}` (`id: 2` para `laguialinux`).
- **Aislamiento de Noticias sin `404` Previos**: Cuando el portal activo es `news` (`NUXT_PUBLIC_PLATFORM_SLUG=news`) y consume la plataforma compartida `laguialinux`, `useApiClient()`, las rutas Nitro (`sitemap.xml`, `feed.xml`, `atom.xml`, `[category]/feed.xml`) y `scripts/refresh_static_feeds.mjs` consultan directamente `/platforms/laguialinux/...` pasando `type=news` en contenidos, categorías y etiquetas sin disparar peticiones previas a `/platforms/news/*`; mientras el backend devuelve `contents_count` globales en `/categories` y `/tags`, la UI evita mostrar recuentos cruzados contradictorios y enlaza al portal de guías cuando una taxonomía solo tiene guías.
- **Carga 100% Dinámica en Cliente (Sin Node.js en Producción)**: Todas las vistas editoriales ejecutan revalidación cliente (`onMounted(() => refresh())`) contra la API V2 aprovechando `ETag` / `If-None-Match` (`304 Not Modified`) y caché SWR de 60s.
- **Protección contra Rate Limit en Build (`300 req/min`)**: Durante `pnpm generate`, `useApiClient` reutiliza caché en memoria del proceso Node de compilación, deduplica peticiones GET idénticas en vuelo y respeta automáticamente `Retry-After` si recibe `HTTP 429`.

---

## 2. Endpoints Consumidos

| Función en `useApiClient` | Endpoint Backend V2 | Propósito |
| :--- | :--- | :--- |
| `getPlatformInfo()` | `GET /platforms/{platformSlug}` | Metadatos del portal, ID numérico real de plataforma, tipos de contenido habilitados y páginas informativas. |
| `resolvePlatformId()` | `GET /platforms/{platformSlug}` | Obtiene y cachea el `platform_id` numérico real para formularios de contacto y newsletter. |
| `getCategories()` | `GET /platforms/{platformSlug}/categories` | Árbol de categorías raíz y subcategorías para el mega-menú, contador de cabecera, vistas de categoría y sitemaps/RSS. |
| `getTags()` | `GET /platforms/{platformSlug}/tags` | Directorio de etiquetas temáticas con `contents_count` para `/etiqueta/[slug]`, buscador y nubes de etiquetas populares. |
| `getContents(query)` | `GET /platforms/{platformSlug}/contents` | Listado paginado y filtrable (`type`, `category`, `tag`, `q`, `sort`, `page`, `per_page`). |
| `getHighlights(query)` | `GET /platforms/{platformSlug}/contents/highlights` | Destacados, últimos contenidos y ranking de tendencias (72h) para portadas. |
| `getContentBySlug(slug, opts)` | `GET /platforms/{platformSlug}/contents/{slug}` | Detalle completo (`include=pages,first_page,seo,metadata,taxonomies,files,related`), normalizando Markdown, Editor.js o HTML. |
| `getContentPage(slug, page, opts)` | `GET /platforms/{platformSlug}/contents/{slug}/pages/{order\|slug}` | Carga de pasos individuales en guías multipágina (`/guia/[slug]/[page]`). |
| `postContact(payload)` | `POST /contact-messages` | Envío del formulario de contacto con validación `422` por campo, protección honeypot y token opcional Cloudflare Turnstile / Google reCAPTCHA. |
| `postNewsletterSubscription(payload)` | `POST /newsletter/subscriptions` | Alta doble opt-in al boletín oficial del portal activo (`email`, `platform_id`, `privacy_accepted: true`). |
| `confirmNewsletter(token)` | `POST /newsletter/subscriptions/{token}/confirmation` | Confirmación de suscripción al boletín mediante acción explícita anti-prefetch. |
| `resendNewsletterVerification(email)` | `POST /newsletter/subscriptions/verification` | Reenvío del correo de verificación con respuesta anti-enumeración. |
| `unsubscribeNewsletter(token)` | `DELETE /newsletter/subscriptions/{token}` | Baja inmediata de la suscripción al boletín (`HTTP 204 No Content`). |

---

## 3. Manejo de Errores y Estados

- **Envelope V2**: Todas las respuestas exitosas siguen `{ success: true, message, data, meta? }`.
- **Errores HTTP (`404`, `422`, `429`, `500`)**:
  - `404`: Desencadena estado `404` real (`createError({ statusCode: 404 })` / `showError`) evitando Soft-404 en buscadores.
  - `422`: Mapea errores de validación por campo (`errors`) en formularios de contacto y newsletter.
  - `429`: Backoff automático respetando `Retry-After` en prerenderizado/cron y mensaje legible con tiempo de espera en cliente.

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
