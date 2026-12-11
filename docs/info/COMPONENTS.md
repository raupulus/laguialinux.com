# Catálogo de Componentes UI

Inventario verificado de componentes Vue/Nuxt implementados en el directorio `components/`, todos alimentados dinámicamente desde la API REST V2 sin datos mock estáticos.

---

## 1. Componentes Base y Estructura Global

### `AppEcosystemBar` (`components/AppEcosystemBar.vue`)
- **Propósito**: Barra superior del ecosistema que permite conmutar entre Guías (`laguialinux.com`) y Noticias (`news.laguialinux.com`) con indicador activo, enlace al canal oficial de Telegram y acceso rápido a contacto.
- **Props**: Ninguna (consume reactivamente `usePlatform()`).

### `AppHeader` (`components/AppHeader.vue`)
- **Propósito**: Cabecera unificada accesible y responsive con detección multi-tenant de isotipo, título, carga SSR/cliente sincronizada del árbol de categorías (`api.getCategories()` -> `navigationStore.setCategories()` antes de renderizar la cabecera para evitar desajustes de hidratación), botón de apertura del mega-menú con **contador dinámico real** (`navigationStore.categoriesCount`, ocultando el badge si es `0`), enlaces directos, botón de búsqueda rápida (`Cmd+K`) y drawer móvil con atributos `aria-expanded` y `aria-controls`.
- **Props**: Ninguna (consume `usePlatform()`, `useApiClient()` y `useNavigationStore()`).

### `CategoryMenu` (`components/CategoryMenu.vue`)
- **Propósito**: Mega-menú desplegable de 2 niveles alimentado al **100% por la API V2** a través del árbol sincronizado en `navigationStore.categories` desde `AppHeader`. Muestra categorías raíz a la izquierda y subcategorías reales a la derecha con filtrado instantáneo, navegación accesible por teclado y drawer móvil.
- **Props**: `loading?: boolean` (por defecto `false`).

### `AppFooter` (`components/AppFooter.vue`)
- **Propósito**: Pie de página multi-tenant adaptable a `laguialinux.com` y `news.laguialinux.com` con 4 bloques (stack tecnológico animado SVG respetando `prefers-reduced-motion`; enlaces adaptados al portal activo; formulario inline funcional de suscripción al boletín conectado a `api.postNewsletterSubscription()`; autor Raúl Caro Pastorino `@raupulus`, contacto `public@laguialinux.com` y redes oficiales), junto con la mención obligatoria `"Código bajo GNU AGPLv3 · Contenidos bajo CC BY-SA 4.0"`.
- **Props**: Ninguna.

### `AppBadge` (`components/AppBadge.vue`)
- **Propósito**: Etiqueta visual para taxonomías, estados de publicación y categorías.
- **Props**: `variant?: 'emerald' | 'orange' | 'slate'` (por defecto `'emerald'`).

---

## 2. Portadas Dinámicas (`components/home/`)

### `HomeGuides` (`components/home/HomeGuides.vue`)
- **Propósito**: Portada dinámica del portal principal (`laguialinux.com`) conectada en vivo a la API V2 (`useApiClient()` + `onMounted(() => refresh())`).
- **Secciones**:
  1. Hero principal con buscador accesible (`<label class="sr-only">`) conectado a `/buscar` y accesos rápidos a herramientas/búsquedas reales.
  2. Carrusel de Últimas Guías Técnicas (`type=guide` desde API V2).
  3. Carrusel de Últimas Noticias (`type=news` desde API V2, enlazando canónicamente a `https://news.laguialinux.com/noticia/{slug}`).
  4. Bloque de los 3 Pilares del ecosistema y botonera social 3D accesible.
  5. Carrusel de Bitácora & Artículos del Blog (`type=blog` desde API V2).

### `HomeNews` (`components/home/HomeNews.vue`)
- **Propósito**: Portada dinámica del portal de actualidad (`news.laguialinux.com`) conectada en vivo a la API V2 (`getContents`, `getHighlights`, `getCategories` y `postNewsletterSubscription` con `onMounted(() => refresh())`).
- **Secciones**:
  1. Ticker de última hora enlazado a la noticia más reciente de la API V2.
  2. `CveAlertBanner` (solo alertas reales publicadas en las últimas 72h) y `KernelWatcherWidget`.
  3. Historia principal destacada + titulares secundarios reales.
  4. Filtro rápido por categorías raíz dinámicas (`/categories`) y feed cronológico paginado.
  5. Columna lateral con ranking 72h (`highlights.trend`), suscripción real a newsletter (resolviendo dinámicamente el `platform_id` de `news`) y slots anti-CLS (`AdSlot`).

---

## 3. Componentes Interactivos, Lectura y Seguridad

- **`ContentRenderer` (`components/ContentRenderer.vue`)**: Renderizador unificado para bloques Editor.js, Markdown y HTML (normalizados y sanitizados contra XSS mediante `normalizeContentBody()` y `sanitizeRichHtml()` en `utils/contentParser.ts`). Renderiza tablas semánticas con `<thead>`/`<th scope="col">`, bloques `TerminalBlock`, alertas y vídeos diferidos `YouTubeLite`.
- **`TerminalBlock` (`components/TerminalBlock.vue`)**: Bloque de comandos con copia inteligente (`utils/terminalGuard.ts`: limpieza de prompts `$`/`#`, modo `sudo`, una sola línea) e intercepción de comandos destructivos mediante `DestructiveWarningModal.vue`.
- **`DestructiveWarningModal` (`components/DestructiveWarningModal.vue`)**: Diálogo modal accesible (`role="dialog"`, `aria-modal="true"`) que advierte antes de copiar comandos peligrosos (`rm -rf /`, `dd` sobre dispositivos de bloque, `mkfs`, fork bombs).
- **`YouTubeLite` (`components/YouTubeLite.vue`)**: Fachada ligera para vídeos de YouTube (`youtube-nocookie.com`) que evita cargar iframes pesados de terceros hasta la interacción explícita del usuario.
- **`SearchModal` (`components/SearchModal.vue`)**: Modal global `Cmd+K` (`role="dialog"`, `aria-modal="true"`) con debounce de 300 ms contra `api.getContents({ q })`, atributos ARIA dinámicos en el combobox (`aria-expanded` sincronizado con resultados) y sugerencias construidas exclusivamente a partir de las etiquetas reales más populares de la API V2 (`api.getTags()`).
- **`KernelWatcherWidget` (`components/KernelWatcherWidget.vue`)**: Monitor de ramas oficiales del Kernel Linux (`mainline`, `stable`, `longterm`) sin dependencia de servidor Node.js: consume el artefacto estático `/kernel-releases.json` (actualizado periódicamente por el cron `scripts/refresh_static_feeds.mjs`) con fallback directo en cliente a `https://www.kernel.org/releases.json`. Si ambas fuentes fallan, permanece oculto sin inventar versiones antiguas.
- **`CveAlertBanner` (`components/CveAlertBanner.vue`)**: Banner reactivo de alertas críticas de ciberseguridad alimentado por la API V2; verifica estrictamente que la alerta tenga menos de 72 horas desde `published_at` y permanece oculto si no hay alertas recientes.
- **`AdSlot` (`components/AdSlot.vue`)**: Contenedor publicitario anti-CLS con reserva de dimensiones fijas, respeto por el consentimiento guardado en `/cookies` (`lgl_cookie_consent`) y ocultación completa en producción cuando `NUXT_PUBLIC_ADSENSE_CLIENT_ID` está vacío.

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
