# Catálogo de Componentes UI

Inventario verificado de componentes Vue/Nuxt implementados en el directorio `components/`.

---

## 1. Componentes Base y Estructura Global

### `AppEcosystemBar` (`components/AppEcosystemBar.vue`)
- **Propósito**: Barra superior de navegación del ecosistema que permite conmutar entre Guías (`laguialinux.com`) y Noticias (`news.laguialinux.com`) con indicador de punto pulsante activo, enlace directo al canal de Telegram y acceso a contacto.
- **Props**: Ninguna (consume reactivamente `usePlatform`).

### `AppHeader` (`components/AppHeader.vue`)
- **Propósito**: Cabecera unificada responsive con detección multi-tenant de isotipo, título, badge de versión (`2.0 Reborn` / `News Portal`), selector y botón de alternancia del mega-menú de categorías con contador, enlaces directos, botón de búsqueda rápida (`Cmd+K`) y menú drawer para dispositivos móviles.
- **Props**: Ninguna (consume reactivamente `usePlatform` y `useNavigationStore`).

### `CategoryMenu` (`components/CategoryMenu.vue`)
- **Propósito**: Mega-menú desplegable de 2 niveles (raíces en columna izquierda con recuentos y subcategorías en rejilla visual derecha) con altura consistente y enlace directo al explorador de categorías.
- **Props**: Ninguna (consume reactivamente `useNavigationStore` y `categoriesData.ts`).

### `AppFooter` (`components/AppFooter.vue`)
- **Propósito**: Pie de página oficial con 4 columnas (stack tecnológico animado SVG con elefante PHP oscilante, cubo Laravel 3D, logo Vue con bote elástico y corazón con pulso continuo; enlaces del proyecto; autor Raúl Caro Pastorino `@raupulus` y email `public@laguialinux.com`; redes sociales y botón YouTube), créditos y mención canónica de licencia dual (`Código bajo GNU AGPLv3 · Contenidos bajo CC BY-SA 4.0`).
- **Props**: Ninguna.

### `AppBadge` (`components/AppBadge.vue`)
- **Propósito**: Etiqueta / píldora visual para taxonomías, estados de publicación, categorías y contadores.
- **Props**:
  - `variant?: 'emerald' | 'orange' | 'slate'` (por defecto `'emerald'`).
- **Slots**:
  - `default`: Contenido de texto o icono del badge.

---

## 2. Portadas y Secciones de Inicio (`components/home/`)

### `HomeGuides` (`components/home/HomeGuides.vue`)
- **Propósito**: Portada dinámica del portal principal de guías (`laguialinux.com`) conectada en vivo a la API V2 (`useApiClient` + revalidación `onMounted`).
- **Secciones incluidas**:
  1. Hero principal con rejilla radial y buscador central conectado a `/buscar` más accesos rápidos a comandos frecuentes (`systemctl`, `fdisk`, `iptables`, `chmod calc`, `btrfs snapshot`).
  2. Carrusel Swiper de Últimas Guías Técnicas (`type=guide` desde API V2): 3 tarjetas visibles simultáneas en desktop, colores esmeralda, contención `overflow: hidden` y controles exteriores.
  3. Carrusel Swiper de Últimas Noticias (`type=news` desde API V2, con fallback a plataforma `news` si procede): 3 tarjetas visibles simultáneas en desktop y navegación lateral exterior.
  4. Los 3 Pilares Fundamentales (LGL Aprender Compartir, Noticias Actualidad y Eventos, Open Source Libertad en lo Digital) con badges flotantes `-mt-5` e ilustraciones temáticas.
  5. Bloque de botones sociales 3D squircle con doble sombra táctil y relieve (YouTube, GitLab, GitHub, Telegram, Mastodon, X).
  6. Carrusel Swiper de Bitácora & Artículos del Blog (`type=blog` desde API V2): 3 tarjetas visibles simultáneas en desktop con contención estricta.

### `HomeNews` (`components/home/HomeNews.vue`)
- **Propósito**: Portada dinámica del portal de actualidad (`news.laguialinux.com`) conectada en vivo a la API V2 (`getContents`, `getHighlights`, `getCategories` y `postNewsletterSubscription` con revalidación `onMounted`).
- **Secciones incluidas**:
  1. Ticker de última hora enlazado a la noticia principal más reciente de la API V2.
  2. Banner de alertas CVE críticas (`CveAlertBanner`) y widget en vivo `KernelWatcherWidget`.
  3. Noticia editorial principal destacada (Hero story) + pila vertical de titulares secundarios desde API V2.
  4. Barra de filtrado rápido por categorías cargada dinámicamente desde `/categories`.
  5. Feed cronológico de noticias con tarjetas de imagen lateral pop-out tridimensional y acciones rápidas.
  6. Columna lateral con ranking 72h de tendencias (`highlights.trend`), formulario de suscripción a newsletter conectado a la API V2 y slots publicitarios anti-CLS (`AdSlot`).

---

## 3. Componentes Interactivos y de Contenido

- **`TerminalBlock` (`components/TerminalBlock.vue`)**: Bloque de comandos con copia inteligente (strip de prompts, modo `sudo`, una sola línea) e intercepción de comandos destructivos mediante `DestructiveWarningModal.vue`.
- **`SearchModal` (`components/SearchModal.vue`)**: Modal interactivo `Cmd+K` con debounce y búsqueda en vivo contra la API V2 (`/contents?q=...`).
- **`ContentRenderer` (`components/ContentRenderer.vue`)**: Renderizador estructurado de bloques Editor.js, Markdown y HTML.
- **`KernelWatcherWidget` (`components/KernelWatcherWidget.vue`)**: Monitor en vivo de versiones oficiales del kernel Linux.
- **`CveAlertBanner` (`components/CveAlertBanner.vue`)**: Banner reactivo de alertas CVE y de seguridad críticas alimentado dinámicamente por la API V2; solo se muestra si existe una alerta real publicada en las últimas 72 horas (oculto por defecto si no hay ninguna alerta reciente).
- **`AdSlot` (`components/AdSlot.vue`)**: Contenedor publicitario anti-CLS con reserva de altura.

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
