# Erratas y Discrepancias Detectadas en la API REST V2

Registro de inconsistencias o peculiaridades entre especificaciones teóricas y respuestas reales de la API V2.

---

## 1. Convención de nombres en URLs de imágenes de categorías

- **Discrepancia**: Mientras casi toda la API V2 utiliza estrictamente `snake_case` para las claves de los recursos (`contents_count`, `published_at`, `views_count`), en el endpoint de categorías (`GET /platforms/{slug}/categories`) las miniaturas vienen bautizadas en `camelCase`:
  - `urlImageMicro`
  - `urlImageSmall`
- **Impacto en Frontend**: Las interfaces TypeScript de `CategoryResource` deben declarar explícitamente estas propiedades en camelCase para evitar accesos `undefined`.

---

## 2. Paridad `name` y `title` en Plataformas

- **Discrepancia**: El modelo de base de datos usa `title`, pero para retrocompatibilidad con clientes v1 la API V2 expone tanto `name` como `title` conteniendo exactamente el mismo string.
- **Impacto en Frontend**: Se puede utilizar cualquiera de los dos, pero se recomienda tipar y consumir `title` o `name` coherentemente.

---

## 3. Campo obligatorio `privacy_accepted` en `POST /newsletter/subscriptions`

- **Discrepancia**: El FormRequest real del backend Laravel exige `privacy_accepted` con reglas `required|accepted` (devolviendo `HTTP 422 {"errors":{"privacy_accepted":["El campo privacy accepted es obligatorio."]}}` si se omite o `"El campo privacy accepted debe ser aceptado."` si es `false`).
- **Impacto en Frontend**: Todos los formularios de suscripción deben exigir casilla explícita de aceptación de privacidad y `useApiClient.postNewsletterSubscription()` debe enviar `privacy_accepted: true` junto con `email` y `platform_id`.

---

## 4. Topología de plataforma `news` frente a `laguialinux`

- **Discrepancia**: En instancias locales existe la plataforma independiente `news` (`id: 5`), mientras que en `https://api.raupulus.dev/api/v2` las noticias publicadas (`type.slug = "news"`) pueden servirse dentro de la colección `/platforms/laguialinux/contents` (`id: 2`) si `/platforms/news` responde `404`.
- **Impacto en Frontend**: `useApiClient()` consulta primero `/platforms/news/...` y, ante `404` o colección vacía, degrada automáticamente a `/platforms/laguialinux/...` forzando estrictamente `type=news` (y filtrando `highlights` exclusivamente al tipo `news` para no mezclar guías ni artículos de blog en `news.laguialinux.com`).

---

## 5. Ordenación `sort=-views_count` ignorada por `GET /platforms/{slug}/contents`

- **Discrepancia**: El endpoint de listado acepta y ordena en servidor por `-published_at`, `published_at`, `title` y `-title`, pero ignora silenciosamente `sort=-views_count` devolviendo el orden por defecto `-published_at`.
- **Impacto en Frontend**: Las vistas de catálogo, categoría, etiqueta y búsqueda ordenan en cliente la página recibida por `views_count` descendente cuando el usuario selecciona `-views_count`.

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
