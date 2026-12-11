<!-- pages/feeds.vue -->
<script setup lang="ts">
import type { ApiResponse, CategoryResource } from '~/types'
import {
  getPreservedAsyncData,
  isUnmodifiedEmptyResponse,
  rememberPreservedAsyncData,
  resolveAsyncDataErrorFallback,
  waitForHydrationComplete,
} from '~/utils/asyncDataFallback'

const nuxtApp = useNuxtApp()
const { platform, isNews } = usePlatform()
const api = useApiClient()

const description =
  'Sindicación abierta y descentralizada sin algoritmos. Copia los canales RSS globales y por categoría para tu agregador (Newsboat, Thunderbird, FreshRSS, Feedly).'

useSeoEngine(() => ({
  title: 'Directorio de Canales RSS 2.0 y Atom 1.0',
  description,
  canonicalUrl: `https://${platform.value.domain}/feeds`,
  imageUrl: '/assets/img/covers/cover_feeds.webp',
  breadcrumbs: [
    { name: 'Inicio', url: '/' },
    { name: 'Canales RSS y Atom', url: '/feeds' },
  ],
}))

interface FeedCard {
  id: string
  title: string
  badge: string
  format: string
  description: string
  path: string
}

// Carga dinámica de categorías reales de la plataforma activa
const feedsCategoriesAsyncKey = `feeds-categories-${platform.value.slug}`
const isValidCategoriesResponse = (
  candidate: unknown
): candidate is ApiResponse<CategoryResource[]> =>
  Boolean(candidate && typeof candidate === 'object' && Array.isArray((candidate as any).data))

const { data: categoriesResponse, refresh: refreshCategories } = await useAsyncData<
  ApiResponse<CategoryResource[]> | null
>(feedsCategoriesAsyncKey, async () => {
  const prevCategories = getPreservedAsyncData<ApiResponse<CategoryResource[]>>(
    nuxtApp,
    feedsCategoriesAsyncKey,
    isValidCategoriesResponse
  )
  try {
    const res = await api.getCategories()
    if (isUnmodifiedEmptyResponse(res) && prevCategories) return prevCategories
    rememberPreservedAsyncData(nuxtApp, feedsCategoriesAsyncKey, res, isValidCategoriesResponse)
    return res
  } catch (err) {
    const fallback = resolveAsyncDataErrorFallback<ApiResponse<CategoryResource[]>>(
      err,
      nuxtApp,
      feedsCategoriesAsyncKey,
      isValidCategoriesResponse
    )
    return fallback.data
  }
})

if (isValidCategoriesResponse(categoriesResponse.value)) {
  rememberPreservedAsyncData(nuxtApp, feedsCategoriesAsyncKey, categoriesResponse.value)
}

let isComponentUnmounted = false

onMounted(async () => {
  await waitForHydrationComplete(nuxtApp)
  if (!isComponentUnmounted) {
    refreshCategories()
  }
})

onUnmounted(() => {
  isComponentUnmounted = true
})

const activeFeeds = computed<FeedCard[]>(() => {
  const globalRssCard: FeedCard = isNews.value
    ? {
        id: 'global-news',
        title: 'Todas las Noticias de GNU/Linux (RSS 2.0)',
        badge: 'Principal RSS',
        format: 'RSS 2.0',
        description:
          'Toda la actualidad en vivo: comunicados del kernel, lanzamientos de distribuciones, hardware y ciberseguridad.',
        path: '/feed.xml',
      }
    : {
        id: 'global-guides',
        title: 'Todas las Guías, Manuales y Blog (RSS 2.0)',
        badge: 'Principal RSS',
        format: 'RSS 2.0',
        description:
          'El canal maestro RSS 2.0 que recopila todas las nuevas guías paso a paso, referencias de terminal y artículos del blog publicados.',
        path: '/feed.xml',
      }

  const globalAtomCard: FeedCard = isNews.value
    ? {
        id: 'global-news-atom',
        title: 'Canal Atom 1.0 de Noticias GNU/Linux',
        badge: 'Principal Atom',
        format: 'Atom 1.0',
        description:
          'Feed estándar RFC 4287 (Atom 1.0) sincronizado con todas las noticias, parches del kernel y alertas de seguridad.',
        path: '/atom.xml',
      }
    : {
        id: 'global-guides-atom',
        title: 'Canal Atom 1.0 de Guías y Blog Técnico',
        badge: 'Principal Atom',
        format: 'Atom 1.0',
        description:
          'Feed estándar RFC 4287 (Atom 1.0) sincronizado con las últimas guías técnicas, chuletas CLI y artículos de La Guía Linux.',
        path: '/atom.xml',
      }

  const remoteCategories: CategoryResource[] = Array.isArray(categoriesResponse.value?.data)
    ? categoriesResponse.value!.data
    : []
  const isSharedNewsPortal = isNews.value && platform.value.apiPlatformSlug !== 'news'
  const apiTypeScoped = Boolean(
    (categoriesResponse.value as any)?.meta?.type ||
      (categoriesResponse.value as any)?.meta?.filtered_by_type
  )
  const visibleCategories = apiTypeScoped
    ? remoteCategories.filter((c) => Number(c.contents_count || 0) > 0)
    : remoteCategories
  const showCounts = !isSharedNewsPortal || apiTypeScoped

  const categoryCards: FeedCard[] = (visibleCategories.length > 0 ? visibleCategories : remoteCategories).map((cat) => ({
    id: `cat-${cat.slug}`,
    title: cat.name,
    badge: showCounts && typeof cat.contents_count === 'number' ? `Temático (${cat.contents_count})` : 'Temático',
    format: 'RSS 2.0',
    description:
      cat.description ||
      (isNews.value
        ? `Canal especializado de noticias y novedades sobre ${cat.name}.`
        : `Canal especializado con nuevas guías técnicas y manuales de ${cat.name}.`),
    path: `/${cat.slug}/feed.xml`,
  }))

  return [globalRssCard, globalAtomCard, ...categoryCards]
})

const copiedFeedId = ref<string | null>(null)

function copyFeedUrl(id: string, url: string) {
  if (import.meta.client && navigator?.clipboard) {
    navigator.clipboard.writeText(url)
    copiedFeedId.value = id
    setTimeout(() => {
      copiedFeedId.value = null
    }, 2500)
  }
}
</script>

<template>
  <div class="max-w-6xl mx-auto w-full px-4 lg:px-8 py-8 flex-1 space-y-12">
    <!-- CABECERA -->
    <header class="space-y-4">
      <div
        class="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono font-bold border"
        :class="platform.themeAccent === 'orange'
          ? 'bg-orange-500/10 border-orange-500/20 text-orange-400'
          : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'"
      >
        <span aria-hidden="true">📡</span> Sindicación Abierta y Descentralizada
      </div>
      <h1 class="text-3xl sm:text-5xl font-black text-white tracking-tight font-heading">
        Directorio de Canales RSS 2.0 y Atom 1.0
      </h1>
      <p class="text-slate-300 text-sm leading-relaxed max-w-3xl">
        Sin algoritmos de recomendación opacos, sin rastreo invasivo y sin depender de redes sociales propietarias. Añade nuestros canales sincronizados con la API a tu lector de feeds preferido y mantente informado cada vez que publiquemos una nueva guía o noticia técnica.
      </p>
    </header>

    <!-- SECCIÓN 1: CANALES DEL PORTAL ACTIVO -->
    <section class="space-y-6">
      <div class="flex items-center justify-between border-b border-slate-800 pb-3">
        <div class="flex items-center gap-3">
          <span
            class="w-3 h-3 rounded-full"
            :class="platform.themeAccent === 'orange' ? 'bg-orange-500' : 'bg-emerald-500'"
          />
          <h2 class="text-xl font-bold text-white font-heading">
            Canales de {{ platform.name }} ({{ platform.domain }})
          </h2>
        </div>
        <span
          class="text-xs font-mono px-2.5 py-1 rounded border font-bold"
          :class="platform.themeAccent === 'orange'
            ? 'bg-orange-500/10 text-orange-400 border-orange-500/20'
            : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'"
        >
          {{ isNews ? 'Actualidad & Alertas' : 'Guías & Sysadmin' }}
        </span>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        <div
          v-for="feed in activeFeeds"
          :key="feed.id"
          class="bg-slate-900/80 rounded-2xl p-5 flex flex-col justify-between shadow-xl space-y-4 border transition-colors"
          :class="feed.badge.includes('Principal')
            ? (platform.themeAccent === 'orange' ? 'border-orange-500/40' : 'border-emerald-500/40')
            : 'border-slate-800 hover:border-slate-700'"
        >
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <span
                class="text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded"
                :class="feed.badge.includes('Principal')
                  ? (platform.themeAccent === 'orange' ? 'bg-orange-500/20 text-orange-300' : 'bg-emerald-500/20 text-emerald-300')
                  : 'bg-slate-800 text-slate-400'"
              >
                {{ feed.badge }}
              </span>
              <span class="text-xs text-slate-400 font-mono">{{ feed.format }}</span>
            </div>
            <h3 class="text-base font-bold text-white">{{ feed.title }}</h3>
            <p class="text-xs text-slate-400 leading-relaxed line-clamp-3">{{ feed.description }}</p>
          </div>

          <div class="space-y-2 pt-2 border-t border-slate-800 font-mono text-xs">
            <div class="flex items-center justify-between bg-slate-950 p-2 rounded-xl border border-slate-800 min-w-0 gap-2">
              <a
                :href="feed.path"
                target="_blank"
                rel="noopener noreferrer"
                class="text-slate-300 hover:text-white truncate text-[11px] min-w-0 flex-1"
              >
                https://{{ platform.domain }}{{ feed.path }}
              </a>
              <button
                type="button"
                class="shrink-0 ml-2 px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer"
                :class="copiedFeedId === feed.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white'"
                @click="copyFeedUrl(feed.id, `https://${platform.domain}${feed.path}`)"
              >
                {{ copiedFeedId === feed.id ? '✓ ¡Copiado!' : 'Copiar' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- SECCIÓN 2: ENLACE AL PORTAL HERMANO -->
    <section class="bg-slate-950/80 border border-slate-800 rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-6">
      <div class="space-y-1 text-center sm:text-left">
        <h2 class="text-base font-bold text-white font-heading">
          {{ isNews ? '¿Buscas las guías y chuletas de comandos?' : '¿Buscas noticias y alertas de ciberseguridad?' }}
        </h2>
        <p class="text-xs text-slate-400">
          {{ isNews
            ? 'Descubre los canales de sindicación técnica en laguialinux.com/feeds'
            : 'Accede a los canales de noticias en tiempo real en news.laguialinux.com/feeds'
          }}
        </p>
      </div>
      <a
        :href="isNews ? 'https://laguialinux.com/feeds' : 'https://news.laguialinux.com/feeds'"
        target="_blank"
        rel="noopener noreferrer"
        class="shrink-0 px-4 py-2 rounded-xl text-xs font-bold transition-all border"
        :class="isNews
          ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500/40'
          : 'bg-orange-600 hover:bg-orange-500 text-white border-orange-500/40'"
      >
        <span>Ver Feeds en {{ isNews ? 'laguialinux.com' : 'news.laguialinux.com' }} ↗</span>
      </a>
    </section>

    <!-- SECCIÓN 3: GUÍA DE LECTORES RECOMENDADOS -->
    <section class="bg-slate-900/60 border border-slate-800 rounded-3xl p-6 sm:p-10 space-y-6">
      <div class="space-y-1">
        <h2 class="text-xl font-bold text-white font-heading">
          Cómo añadir los feeds a tu lector de RSS favorito
        </h2>
        <p class="text-xs text-slate-400">
          Recomendaciones de clientes de código abierto para leer contenidos cómodamente:
        </p>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div class="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl space-y-2">
          <div class="font-bold text-white flex items-center gap-2">
            <span class="text-emerald-400 font-mono" aria-hidden="true">&gt;_</span>
            <span>Newsboat (CLI)</span>
          </div>
          <p class="text-slate-400 text-[11px] leading-relaxed">
            Lector en consola para terminal Linux. Añade la URL directamente a tu fichero <code class="text-slate-300">~/.newsboat/urls</code>.
          </p>
        </div>

        <div class="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl space-y-2">
          <div class="font-bold text-white flex items-center gap-2">
            <span aria-hidden="true">🐦</span>
            <span>Mozilla Thunderbird</span>
          </div>
          <p class="text-slate-400 text-[11px] leading-relaxed">
            Cliente de correo y RSS de escritorio. Crea una cuenta de «Canales de noticias / Blogs» y pega el enlace del feed.
          </p>
        </div>

        <div class="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl space-y-2">
          <div class="font-bold text-white flex items-center gap-2">
            <span aria-hidden="true">🏠</span>
            <span>FreshRSS / Miniflux</span>
          </div>
          <p class="text-slate-400 text-[11px] leading-relaxed">
            Servidores auto-alojados en tu propio VPS o Raspberry Pi. Sincronización instantánea con aplicaciones móviles abiertas.
          </p>
        </div>

        <div class="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl space-y-2">
          <div class="font-bold text-white flex items-center gap-2">
            <span aria-hidden="true">🌐</span>
            <span>Feedly / Inoreader</span>
          </div>
          <p class="text-slate-400 text-[11px] leading-relaxed">
            Agregadores web multiplataforma. Pega la URL en la barra de búsqueda de suscripciones para añadir el canal a tu biblioteca.
          </p>
        </div>
      </div>
    </section>
  </div>
</template>
