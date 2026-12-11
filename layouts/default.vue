<script setup lang="ts">
// Layout maestro unificado para La Guía Linux y Noticias con enlace accesible de salto a contenido
const { isNews } = usePlatform()
</script>

<template>
  <div class="flex min-h-screen flex-col bg-[#080c14] text-slate-100">
    <!-- Enlace accesible para saltar bloques repetidos (WCAG 2.4.1) -->
    <a
      href="#main-content"
      class="skip-link font-mono text-xs font-bold"
      :class="isNews ? 'bg-orange-500 text-slate-950' : 'bg-emerald-400 text-slate-950'"
    >
      Saltar al contenido principal
    </a>

    <!-- Cabecera Modular Adaptable -->
    <AppHeader />

    <!-- Área Única de Contenido Principal (único landmark <main> por página) -->
    <main id="main-content" tabindex="-1" class="flex-1 focus:outline-none">
      <slot />
    </main>

    <!-- Modal de Búsqueda Global (Cmd+K / Ctrl+K) -->
    <SearchModal />

    <!-- Pie de Página Oficial con Licenciamiento Dual -->
    <AppFooter />
  </div>
</template>
