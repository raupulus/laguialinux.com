# Módulo: Estado de Navegación (`navigation-state`)

> **Ruta del código**: [`stores/navigation.ts`](../../stores/navigation.ts)  
> **Estado**: `Activo`

---

## 1. Qué hace y qué NO hace

### Qué hace
- Gestiona el estado reactivo de apertura/cierre del mega-menú de categorías (`isCategoryMenuOpen`), del modal de búsqueda global `Cmd+K` (`isSearchOpen`) y del drawer lateral móvil (`isMobileDrawerOpen`).
- Almacena la lista real de categorías raíz cargadas desde la API V2 (`categories`), indica si los recuentos vienen filtrados por tipo (`categoriesTypeScoped`) y expone el getter computado `categoriesCount` para mostrar en `AppHeader.vue` el número exacto y dinámico de categorías disponibles (sin valores fijos hardcodeados ni contadores globales engañosos en portales filtrados por tipo).
- Mantiene la categoría raíz activa en el mega-menú (`activeRootCategory`) y aplica exclusión mutua entre menús y buscador.

### Qué NO hace
- NO realiza peticiones HTTP directas (recibe las categorías hidratadas desde `CategoryMenu.vue` a través de `setCategories()`).
- NO persiste estado volátil de UI en `localStorage`.

---

## 2. Modelo de datos y tipos

```typescript
isCategoryMenuOpen: Ref<boolean>
isSearchOpen: Ref<boolean>
isMobileDrawerOpen: Ref<boolean>
activeRootCategory: Ref<string | null>
categories: Ref<CategoryResource[]>
categoriesTypeScoped: Ref<boolean>
categoriesCount: ComputedRef<number>
```

---

## 3. Flujos principales

1. **Sincronización dinámica de categorías**: `AppHeader.vue` consulta `api.getCategories()` (en SSG y en `onMounted`) e invoca `navigationStore.setCategories(list, isTypeScoped)`. `CategoryMenu.vue` oculta recuentos globales sin filtrar por tipo en `news.laguialinux.com` para evitar contradicciones entre guías y noticias.
2. **Exclusión mutua de paneles**: `toggleCategoryMenu()`, `openSearch()` y `toggleMobileDrawer()` cierran automáticamente los demás paneles abiertos.

---

## 4. Puntos de entrada

- Estado y getters: `isCategoryMenuOpen`, `isSearchOpen`, `isMobileDrawerOpen`, `activeRootCategory`, `categories`, `categoriesCount`.
- Acciones:
  - `setCategories(list: CategoryResource[], isTypeScoped?: boolean)`
  - `setActiveRootCategory(slug: string | null)`
  - `toggleCategoryMenu()`, `closeCategoryMenu()`
  - `openSearch()`, `toggleSearch()`, `closeSearch()`
  - `toggleMobileDrawer()`, `closeMobileDrawer()`
  - `closeAllOverlays()`

---

## 5. Dependencias

- **Hacia adentro**: `pinia`, `types/category.ts`
- **Hacia afuera**:
  - `components/AppHeader.vue`
  - `components/CategoryMenu.vue`
  - `components/SearchModal.vue`
  - `layouts/default.vue`

---

## 6. Configuración

No requiere variables de entorno propias.

---

## 7. Trampas conocidas

- Todos los overlays se inicializan en `false` durante SSR/SSG y `categoriesCount` arranca en `0` hasta recibir datos reales de la API para evitar desajustes de hidratación o contadores ficticios.

---

## 8. Tests que lo cubren

- [x] `tests/e2e/tier1-features/f14-unified-header-drawer.mjs` y `f15-category-megamenu-tree.mjs`.
- [x] `tests/production-audit.mjs` (ausencia de contadores o listas de categorías hardcodeadas).

---

## 9. Pendiente real

- Ninguno bloqueante en el estado actual.

---
> Creado: 2026-10-12 · Última revisión: 2026-12-11
