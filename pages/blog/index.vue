<script setup lang="ts">
/**
 * pages/blog/index.vue
 * Catálogo del Blog Técnico de La Guía Linux conectado 100% a la API V2
 * Licencia: GNU AGPLv3
 * Autor: Raúl Caro Pastorino (https://raupulus.dev)
 */

import type { ApiPaginatedResponse, CategoryResource, ContentResource } from '~/types'
import {
  estimateReadingLabel,
  extractPrimaryCategory,
  GUIDES_CANONICAL_DOMAIN,
} from '~/utils/contentRouting'
import {
  getPreservedAsyncData,
  isUnmodifiedEmptyResponse,
  rememberPreservedAsyncData,
  resolveAsyncDataErrorFallback,
  waitForHydrationComplete,
} from '~/utils/asyncDataFallback'

const nuxtApp = useNuxtApp()
const { platform } = usePlatform()
const api = useApiClient()

// 1. Filtros Reactivos
const selectedCategory = ref('')
const searchQuery = ref('')
const debouncedSearch = ref('')
let debounceTimer: ReturnType<typeof setTimeout> | null = null

watch(searchQuery, (val) => {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debouncedSearch.value = val.trim()
  }, 300)
})

// 2. Carga de Categorías reales y Artículos del Blog desde API V2
let lastCategoriesClientFetchAt = 0
let lastPostsClientFetchAt = 0

const blogCategoriesAsyncKey = `blog-categories-${platform.value.slug}`
const isValidBlogCategories = (items: unknown): items is CategoryResource[] =>
  Array.isArray(items) && items.length > 0

const { data: blogCategoriesResponse, refresh: refreshCategories } = await useAsyncData<
  CategoryResource[]
>(blogCategoriesAsyncKey, async () => {
  const prevCategories = getPreservedAsyncData<CategoryResource[]>(
    nuxtApp,
    blogCategoriesAsyncKey,
    isValidBlogCategories
  )
  if (import.meta.client) lastCategoriesClientFetchAt = Date.now()
  try {
    const res = await api.getCategories({ query: { type: 'blog' } })
    if (Array.isArray(res?.data)) {
      const isScoped = Boolean((res as any)?.meta?.type || (res as any)?.meta?.filtered_by_type)
      const list = isScoped
        ? res.data.filter((c) => Number(c.contents_count || 0) > 0)
        : res.data
      const finalList = list.length > 0 ? list : res.data
      rememberPreservedAsyncData(nuxtApp, blogCategoriesAsyncKey, finalList, isValidBlogCategories)
      return finalList
    }
    if (isUnmodifiedEmptyResponse(res) && prevCategories) return prevCategories
    return []
  } catch (err) {
    const fallback = resolveAsyncDataErrorFallback<CategoryResource[]>(
      err,
      nuxtApp,
      blogCategoriesAsyncKey,
      isValidBlogCategories
    )
    return fallback.data ?? []
  }
})

if (isValidBlogCategories(blogCategoriesResponse.value)) {
  rememberPreservedAsyncData(nuxtApp, blogCategoriesAsyncKey, blogCategoriesResponse.value)
}

const categories = computed<CategoryResource[]>(() => blogCategoriesResponse.value || [])

const isOffline = ref(false)
const blogPostsAsyncKey = computed(
  () =>
    `blog-posts-catalog:${platform.value.slug}:${selectedCategory.value}:${debouncedSearch.value}`
)
const isValidPaginatedPosts = (
  candidate: unknown
): candidate is ApiPaginatedResponse<ContentResource> =>
  Boolean(candidate && typeof candidate === 'object' && Array.isArray((candidate as any).data))

const {
  data: blogPostsResponse,
  status,
  refresh: refreshBlogPosts,
} = await useAsyncData<ApiPaginatedResponse<ContentResource> | null>(
  blogPostsAsyncKey,
  async () => {
    const activeKey = blogPostsAsyncKey.value
    const prevPosts = getPreservedAsyncData<ApiPaginatedResponse<ContentResource>>(
      nuxtApp,
      activeKey,
      isValidPaginatedPosts
    )
    if (import.meta.client) lastPostsClientFetchAt = Date.now()
    try {
      const params: Record<string, any> = {
        type: 'blog',
        per_page: 30,
        sort: '-published_at',
      }
      if (selectedCategory.value) params.category = selectedCategory.value
      if (debouncedSearch.value) params.q = debouncedSearch.value

      const res = await api.getContents(params)
      if (isUnmodifiedEmptyResponse(res) && prevPosts) {
        isOffline.value = false
        return prevPosts
      }
      isOffline.value = false
      rememberPreservedAsyncData(nuxtApp, activeKey, res, isValidPaginatedPosts)
      return res
    } catch (err) {
      const fallback = resolveAsyncDataErrorFallback<ApiPaginatedResponse<ContentResource>>(
        err,
        nuxtApp,
        activeKey,
        isValidPaginatedPosts
      )
      if (fallback.preserved && fallback.data) {
        isOffline.value = false
        return fallback.data
      }
      isOffline.value = !fallback.notFound
      return null
    }
  },
  {
    watch: [selectedCategory, debouncedSearch],
  }
)

if (isValidPaginatedPosts(blogPostsResponse.value)) {
  rememberPreservedAsyncData(nuxtApp, blogPostsAsyncKey.value, blogPostsResponse.value)
}

const hasCurrentPostsPayload = computed(() =>
  Boolean(
    getPreservedAsyncData<ApiPaginatedResponse<ContentResource>>(
      nuxtApp,
      blogPostsAsyncKey.value,
      (r) => isValidPaginatedPosts(r) && r.data.length > 0
    )
  )
)

const filteredPosts = computed<ContentResource[]>(() => {
  if (Array.isArray(blogPostsResponse.value?.data)) {
    return blogPostsResponse.value.data
  }
  return []
})

const totalPostsCount = computed(() => {
  return blogPostsResponse.value?.meta?.total ?? filteredPosts.value.length
})

const getPostDate = (isoStr?: string | null) => {
  if (!isoStr) return 'Reciente'
  try {
    return new Date(isoStr).toLocaleDateString('es-ES', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Europe/Madrid',
    })
  } catch {
    return isoStr
  }
}

const getPostBadge = (post: ContentResource): string => {
  if (selectedCategory.value) {
    const found = categories.value.find((c) => c.slug === selectedCategory.value)
    if (found) return found.name
  }
  return extractPrimaryCategory(post)?.name || post.type?.name || 'Blog Técnico'
}

const getPostImage = (post: ContentResource): string => {
  return (
    post.image?.thumbnails?.medium ||
    post.image?.thumbnails?.large ||
    post.image?.url ||
    '/assets/img/covers/cover_blog.webp'
  )
}

const resetFilters = () => {
  selectedCategory.value = ''
  searchQuery.value = ''
  debouncedSearch.value = ''
}

let isComponentUnmounted = false

onMounted(async () => {
  await waitForHydrationComplete(nuxtApp)
  if (isComponentUnmounted) return
  if (Date.now() - lastCategoriesClientFetchAt > 3000) {
    refreshCategories()
  }
  if (Date.now() - lastPostsClientFetchAt > 3000) {
    refreshBlogPosts()
  }
})

onUnmounted(() => {
  isComponentUnmounted = true
  if (debounceTimer) clearTimeout(debounceTimer)
})

useSeoEngine(() => ({
  title: 'El Blog de La Guía Linux · Reflexiones, Hardware y Vivencias Open Source',
  description:
    'Artículos técnicos de opinión, vivencias administrando servidores, hardware open source y reflexiones sobre GNU/Linux y software libre.',
  canonicalUrl: `https://${GUIDES_CANONICAL_DOMAIN}/blog`,
  imageUrl: '/assets/img/covers/cover_blog.webp',
  breadcrumbs: [
    { name: 'Inicio', url: '/' },
    { name: 'Blog', url: '/blog' },
  ],
}))
</script>

<template>
  <div class="min-h-screen flex flex-col font-body">

    <!-- 1. CABECERA EDITORIAL DEL BLOG -->
    <section class="py-12 border-b border-slate-800/80 bg-gradient-to-b from-slate-900/60 to-[#080c14]">
      <div class="max-w-7xl mx-auto px-4 lg:px-8 text-center">

        <span class="text-xs font-mono uppercase tracking-widest text-rose-400 mb-2 block font-semibold">
          Bitácora Técnica Personal &amp; Ecosistema
        </span>
        <h1 class="font-heading font-black text-3xl sm:text-5xl text-white tracking-tight mb-4">
          Nuestro <span class="text-transparent bg-clip-text bg-gradient-to-r from-rose-400 via-amber-300 to-orange-400">Blog</span>
        </h1>
        <p class="text-slate-300 text-sm sm:text-base max-w-2xl mx-auto mb-8 font-normal leading-relaxed">
          Reflexiones de ingeniería, vivencias administrando servidores, arquitectura de software, entornos de terminal y filosofía del software libre.
        </p>

        <!-- BARRA DE FILTROS SUPERIORES -->
        <div class="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 max-w-4xl mx-auto shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">

          <!-- FILTRO DE CATEGORÍA -->
          <div class="w-full sm:w-auto flex-1">
            <label for="filter-category" class="block text-left text-[11px] font-mono text-slate-400 mb-1">
              Filtrar por categoría
            </label>
            <div class="relative">
              <select
                id="filter-category"
                v-model="selectedCategory"
                class="w-full bg-slate-950 border border-slate-700/80 rounded-xl px-3.5 py-2 pr-8 text-xs text-white focus:outline-none focus:border-rose-500 appearance-none font-medium cursor-pointer"
              >
                <option value="">Todas las categorías ({{ totalPostsCount }})</option>
                <option v-for="cat in categories" :key="cat.slug" :value="cat.slug">
                  {{ cat.name }}
                </option>
              </select>
              <span aria-hidden="true" class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none text-xs">▼</span>
            </div>
          </div>

          <!-- BÚSQUEDA EN EL BLOG -->
          <div class="w-full sm:w-auto flex-1">
            <label for="blog-search" class="block text-left text-[11px] font-mono text-slate-400 mb-1">
              Búsqueda de palabras clave
            </label>
            <div class="relative">
              <input
                id="blog-search"
                v-model="searchQuery"
                type="search"
                placeholder="Buscar artículos..."
                class="w-full bg-slate-950 border border-slate-700/80 rounded-xl px-3.5 py-2 pr-8 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-rose-500 font-mono"
              />
              <span aria-hidden="true" class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs">🔍</span>
            </div>
          </div>

        </div>

      </div>
    </section>

    <!-- 2. CONTENIDO PRINCIPAL: GRILLA DE ARTÍCULOS -->
    <div class="max-w-7xl mx-auto px-4 lg:px-8 py-16 flex-1 w-full space-y-12">

      <!-- LOADING -->
      <div v-if="status === 'pending' && !hasCurrentPostsPayload" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        <div v-for="i in 6" :key="i" class="rounded-3xl bg-slate-900/50 border border-slate-800 p-6 space-y-4 animate-pulse">
          <div class="aspect-video w-full bg-slate-800 rounded-2xl"></div>
          <div class="h-5 w-3/4 bg-slate-800 rounded"></div>
          <div class="h-14 w-full bg-slate-800 rounded"></div>
        </div>
      </div>

      <!-- SIN RESULTADOS -->
      <div v-else-if="filteredPosts.length === 0" class="text-center py-20 bg-slate-900/40 rounded-3xl border border-slate-800">
        <span aria-hidden="true" class="text-4xl mb-3 block">📭</span>
        <h2 class="font-heading text-lg font-bold text-white mb-2">
          {{ isOffline ? 'No se pudo consultar la API del blog' : 'No se encontraron artículos' }}
        </h2>
        <p class="text-xs text-slate-400 mb-4">
          {{ isOffline ? 'Verifica la conexión e inténtalo de nuevo.' : 'Intenta ajustar los filtros de búsqueda o categoría.' }}
        </p>
        <button
          type="button"
          @click="isOffline ? refreshBlogPosts() : resetFilters()"
          class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-mono text-white transition-colors cursor-pointer"
        >
          {{ isOffline ? 'Reintentar' : 'Restablecer Filtros' }}
        </button>
      </div>

      <!-- LISTADO DE TARJETAS -->
      <div v-else class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">

        <article
          v-for="post in filteredPosts"
          :key="post.id"
          class="group rounded-3xl bg-slate-900 border border-slate-800 shadow-xl flex flex-col justify-between relative overflow-hidden hover:border-rose-500/50 transition-all duration-300 hover:-translate-y-1"
        >
          <!-- IMAGEN SUPERIOR -->
          <div class="relative aspect-video w-full bg-slate-950 overflow-hidden border-b border-slate-800/80">
            <img
              :src="getPostImage(post)"
              :alt="post.image?.alt || post.title"
              class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              loading="lazy"
            />
            <div class="absolute inset-0 bg-gradient-to-t from-slate-900 via-transparent to-transparent"></div>

            <div class="absolute bottom-3 left-4">
              <span class="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30 backdrop-blur-md">
                {{ getPostBadge(post) }}
              </span>
            </div>
          </div>

          <!-- CUERPO DE LA TARJETA -->
          <div class="p-6 flex-1 flex flex-col justify-between space-y-4">
            <div>
              <div class="flex items-center justify-between text-xs text-slate-400 mb-2 font-mono">
                <span>📅 {{ getPostDate(post.published_at) }}</span>
                <span>⏱️ {{ estimateReadingLabel(post) }}</span>
              </div>

              <h2 class="font-heading font-bold text-lg text-white group-hover:text-rose-400 transition-colors leading-snug line-clamp-2">
                <NuxtLink :to="`/blog/${post.slug}`">
                  {{ post.title }}
                </NuxtLink>
              </h2>

              <p class="text-xs text-slate-400 leading-relaxed mt-2 line-clamp-3 font-normal">
                {{ post.excerpt || post.seo_description }}
              </p>
            </div>

            <div class="pt-2 flex items-center justify-between">
              <NuxtLink
                :to="`/blog/${post.slug}`"
                class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white font-bold text-xs transition-all shadow"
              >
                <span>Leer artículo</span>
                <span aria-hidden="true">→</span>
              </NuxtLink>
              <span v-if="post.views_count" class="text-[11px] font-mono text-slate-400">
                👁 {{ post.views_count }}
              </span>
            </div>
          </div>

          <footer class="bg-slate-950/80 border-t border-slate-800/80 px-6 py-2.5 flex items-center justify-between text-[11px] text-slate-400 font-mono">
            <span>Raúl Caro Pastorino</span>
            <span class="text-slate-500">@raupulus</span>
          </footer>

        </article>

      </div>

    </div>

  </div>
</template>
