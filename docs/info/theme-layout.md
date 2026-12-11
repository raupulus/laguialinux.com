# Módulo: Sistema de Maquetación, Accesibilidad y Temas (`theme-layout`)

> **Ruta del código**: [`layouts/default.vue`](../../layouts/default.vue), [`assets/css/main.css`](../../assets/css/main.css), [`error.vue`](../../error.vue)  
> **Estado**: `Activo`

---

## 1. Qué hace y qué NO hace

### Qué hace
- Provee la estructura semántica accesible común para todas las páginas: enlace de salto rápido al contenido (`<a href="#main-content">Saltar al contenido principal</a>`), barras superiores (`AppEcosystemBar`, `AppHeader`, `CategoryMenu`), **un único landmark `<main id="main-content" tabindex="-1">`** por documento, `AppFooter` y `SearchModal`.
- Adapta dinámicamente la paleta visual (`emerald` para `laguialinux.com`, `orange` para `news.laguialinux.com`) a partir de `usePlatform()`, incluyendo también la página global de errores `error.vue`.
- Centraliza en `assets/css/main.css` los tokens `@theme` de Tailwind v4, estilos de foco visible (`:focus-visible`) y soporte completo de accesibilidad `prefers-reduced-motion: reduce`.
- Asegura en el pie de página la mención canónica obligatoria: `"Código bajo GNU AGPLv3 · Contenidos bajo CC BY-SA 4.0"`.

### Qué NO hace
- Las vistas individuales bajo `pages/` y componentes bajo `components/` **NO** declaran etiquetas `<main>` propias (usan `<div>`, `<article>` o `<section>`) para cumplir estrictamente la regla WCAG 2.2 AA de landmark `<main>` único y no anidado.

---

## 2. Modelo de datos y tipos

Consume `PlatformConfig` desde `usePlatform()` y el estado de overlays desde `useNavigationStore()`.

---

## 3. Flujos principales

1. **Montaje del Layout**: `app.vue` envuelve `<NuxtPage />` dentro de `<NuxtLayout>` (`layouts/default.vue`).
2. **Atajo global de búsqueda**: escucha `Cmd+K` / `Ctrl+K` para abrir `SearchModal.vue` y `Escape` para cerrar overlays activos.
3. **Gestión de errores (`error.vue`)**: adapta colores, mensajes (`404` vs error general) y acciones de retorno al portal activo (`Guías` vs `Noticias`) emitiendo `noindex, nofollow` en páginas de error.

---

## 4. Puntos de entrada

- `layouts/default.vue`
- `assets/css/main.css`
- `error.vue`

---

## 5. Dependencias

- **Hacia adentro**:
  - `components/AppEcosystemBar.vue`
  - `components/AppHeader.vue`
  - `components/CategoryMenu.vue`
  - `components/AppFooter.vue`
  - `components/SearchModal.vue`
  - `composables/usePlatform.ts`
  - `stores/navigation.ts`
- **Hacia afuera**:
  - `app.vue` y todas las rutas en `pages/**`.

---

## 6. Configuración

- `NUXT_PUBLIC_THEME_ACCENT` (`emerald` | `orange`).
- `NUXT_PUBLIC_PLATFORM_NAME` y `NUXT_PUBLIC_PLATFORM_SLUG`.

---

## 7. Trampas conocidas

- Nunca envolver el template raíz de una página en `<main>`: el único `<main id="main-content">` del DOM pertenece a `layouts/default.vue` (verificado automáticamente por `tests/production-audit.mjs`).

---

## 8. Tests que lo cubren

- [x] `tests/production-audit.mjs` (Suite 1 y Suite 4: verificación de skip-link `#main-content`, exactamente 1 `<main>` en el HTML prerenderizado, cero `<main>` en `pages/` y `components/`, tablas con `<th scope="col">` y presencia de la mención de licencia dual).
- [x] `tests/e2e/tier1-features/f03-tailwind-design-tokens.mjs` y `f13-ecosystem-top-bar.mjs`.

---

## 9. Pendiente real

- Ninguno bloqueante en el estado actual.

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
