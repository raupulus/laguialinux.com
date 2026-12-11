<script setup lang="ts">
import type {
  ApiPaginatedResponse,
  ApiResponse,
  CollectionQueryParams,
  ContentResource,
  PlatformResource,
  TagResource,
} from '~/types'
import {
  estimateReadingLabel,
  extractContentTags,
  extractPrimaryCategory,
  GUIDES_CANONICAL_DOMAIN,
  isExternalHref,
  resolveContentHref,
} from '~/utils/contentRouting'
import {
  getPreservedAsyncData,
  isUnmodifiedEmptyResponse,
  rememberPreservedAsyncData,
  resolveAsyncDataErrorFallback,
  waitForHydrationComplete,
} from '~/utils/asyncDataFallback'
import { formatDate } from '~/utils/formatters'

const nuxtApp = useNuxtApp()
const route = useRoute()
const router = useRouter()
const { platform, isNews } = usePlatform()
const api = useApiClient()

// =============================================================================
// 1. Identificación y Recuperación de la Etiqueta desde API V2
// =============================================================================
const tagSlug = computed(() => {
  try {
    return decodeURIComponent(String(route.params.slug || ''))
  } catch {
    return String(route.params.slug || '')
  }
})

const tagsLoaded = ref(false)
const tagsNetworkError = ref(false)
const contentsLoaded = ref(false)
const contentsNotFound = ref(false)
let lastTagsClientFetchAt = 0
let lastPlatformClientFetchAt = 0
let lastContentsClientFetchAt = 0

const tagsAsyncKey = `tags-${platform.value.slug}`
const isValidTagsResponse = (candidate: unknown): candidate is ApiResponse<TagResource[]> =>
  Boolean(candidate && typeof candidate === 'object' && Array.isArray((candidate as any).data))

const {
  data: tagsResponse,
  status: tagsStatus,
  refresh: refreshTags,
} = await useAsyncData<ApiResponse<TagResource[]> | null>(tagsAsyncKey, async () => {
  const prevTags = getPreservedAsyncData<ApiResponse<TagResource[]>>(
    nuxtApp,
    tagsAsyncKey,
    isValidTagsResponse
  )
  if (import.meta.client) lastTagsClientFetchAt = Date.now()
  try {
    const res = await api.getTags()
    if (isUnmodifiedEmptyResponse(res) && prevTags) {
      tagsLoaded.value = true
      tagsNetworkError.value = false
      return prevTags
    }
    tagsLoaded.value = true
    tagsNetworkError.value = false
    rememberPreservedAsyncData(nuxtApp, tagsAsyncKey, res, isValidTagsResponse)
    return res
  } catch (err) {
    const fallback = resolveAsyncDataErrorFallback<ApiResponse<TagResource[]>>(
      err,
      nuxtApp,
      tagsAsyncKey,
      isValidTagsResponse
    )
    tagsNetworkError.value = !fallback.notFound
    if (fallback.preserved && fallback.data) {
      tagsLoaded.value = true
      return fallback.data
    }
    tagsLoaded.value = fallback.notFound
    return null
  }
})

if (Array.isArray(tagsResponse.value?.data)) {
  tagsLoaded.value = true
  rememberPreservedAsyncData(nuxtApp, tagsAsyncKey, tagsResponse.value, isValidTagsResponse)
}

const tagPlatformInfoAsyncKey = `tag-platform-info-${platform.value.slug}`
const isValidPlatformInfoResponse = (
  candidate: unknown
): candidate is ApiResponse<PlatformResource> =>
  Boolean(candidate && typeof candidate === 'object' && Boolean((candidate as any).data))

const { data: platformInfoResponse, refresh: refreshPlatformInfo } = await useAsyncData<
  ApiResponse<PlatformResource> | null
>(tagPlatformInfoAsyncKey, async () => {
  const prevPlatform = getPreservedAsyncData<ApiResponse<PlatformResource>>(
    nuxtApp,
    tagPlatformInfoAsyncKey,
    isValidPlatformInfoResponse
  )
  if (import.meta.client) lastPlatformClientFetchAt = Date.now()
  try {
    const res = await api.getPlatformInfo()
    if (isUnmodifiedEmptyResponse(res) && prevPlatform) return prevPlatform
    rememberPreservedAsyncData(nuxtApp, tagPlatformInfoAsyncKey, res, isValidPlatformInfoResponse)
    return res
  } catch (err) {
    const fallback = resolveAsyncDataErrorFallback<ApiResponse<PlatformResource>>(
      err,
      nuxtApp,
      tagPlatformInfoAsyncKey,
      isValidPlatformInfoResponse
    )
    return fallback.data
  }
})

if (isValidPlatformInfoResponse(platformInfoResponse.value)) {
  rememberPreservedAsyncData(nuxtApp, tagPlatformInfoAsyncKey, platformInfoResponse.value)
}

const isSharedNewsPortal = computed(
  () => isNews.value && platform.value.apiPlatformSlug !== 'news'
)

const apiTagsTypeScoped = computed(() => {
  const meta = (tagsResponse.value as any)?.meta
  return Boolean(meta?.type || meta?.filtered_by_type)
})

const showTagCounts = computed(() => !isSharedNewsPortal.value || apiTagsTypeScoped.value)

const allTags = computed<TagResource[]>(() => {
  if (Array.isArray(tagsResponse.value?.data)) {
    return tagsResponse.value.data
  }
  return []
})

const popularTags = computed<TagResource[]>(() => {
  const withContents = allTags.value.filter((t) => Number(t.contents_count || 0) > 0)
  const source = withContents.length > 0 ? withContents : allTags.value
  return [...source]
    .sort((a, b) => (b.contents_count || 0) - (a.contents_count || 0))
    .slice(0, 24)
})

const guidesPortalTagUrl = computed(
  () => `https://${GUIDES_CANONICAL_DOMAIN}/etiqueta/${encodeURIComponent(tagSlug.value)}`
)

const matchedTag = computed<TagResource | undefined>(() => {
  return allTags.value.find((t) => t.slug.toLowerCase() === tagSlug.value.toLowerCase())
})

const currentTag = computed<TagResource>(() => {
  if (matchedTag.value) return matchedTag.value
  return {
    id: 0,
    slug: tagSlug.value,
    name: tagSlug.value ? tagSlug.value.charAt(0).toUpperCase() + tagSlug.value.slice(1) : 'Etiqueta',
    color: isNews.value ? '#f97316' : '#10b981',
    contents_count: 0,
  }
})

const contentTypes = computed(() => {
  if (isNews.value) {
    return [
      { slug: '', name: 'Todas las noticias' },
      { slug: 'news', name: 'Noticias' },
    ]
  }
  const rawTypes = (platformInfoResponse.value?.data as any)?.contents?.types
  if (Array.isArray(rawTypes) && rawTypes.length > 0) {
    return [
      { slug: '', name: 'Todos' },
      ...rawTypes
        .filter((t: any) => t?.slug && t?.name && t.slug !== 'news')
        .map((t: any) => ({ slug: String(t.slug), name: String(t.name) })),
    ]
  }
  return [
    { slug: '', name: 'Todos' },
    { slug: 'guide', name: 'Guías' },
    { slug: 'blog', name: 'Blog' },
  ]
})

// =============================================================================
// 2. Parámetros de Consulta Reactivos
// =============================================================================
const currentPage = computed(() => {
  const p = Number(route.query.page)
  return Number.isFinite(p) && p > 0 ? Math.floor(p) : 1
})
const currentSort = computed(() => (route.query.sort as string) || '-published_at')
const currentType = computed(() => (route.query.tipo as string) || '')

const updateQuery = (newParams: Record<string, any>) => {
  const current = { ...route.query }
  const merged: Record<string, any> = { ...current, ...newParams }

  if (!merged.page || merged.page === 1) delete merged.page
  if (!merged.tipo) delete merged.tipo
  if (merged.sort === '-published_at') delete merged.sort

  router.push({
    path: route.path,
    query: merged,
  })
}

const setSort = (sortVal: string) => {
  updateQuery({ sort: sortVal, page: 1 })
}

const setType = (typeVal: string) => {
  updateQuery({ tipo: typeVal || undefined, page: 1 })
}

const setPage = (pageNumber: number) => {
  if (pageNumber < 1) return
  updateQuery({ page: pageNumber })
  if (import.meta.client) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

const navigateToTag = (newSlug: string) => {
  router.push(`/etiqueta/${newSlug}`)
}

// =============================================================================
// 3. Consulta de Publicaciones Asociadas 100% desde API V2
// =============================================================================
const isOffline = ref(false)

const queryParams = computed<CollectionQueryParams>(() => {
  const p: CollectionQueryParams = {
    tag: tagSlug.value,
    page: currentPage.value,
    per_page: 12,
    sort: currentSort.value,
  }
  if (isNews.value) {
    p.type = 'news'
  } else if (currentType.value) {
    p.type = currentType.value
  }
  return p
})

const tagContentsAsyncKey = computed(
  () =>
    `tag-contents:${platform.value.slug}:${tagSlug.value.toLowerCase()}:${currentPage.value}:${currentSort.value}:${currentType.value}`
)
const isValidPaginatedContents = (
  candidate: unknown
): candidate is ApiPaginatedResponse<ContentResource> =>
  Boolean(candidate && typeof candidate === 'object' && Array.isArray((candidate as any).data))

const {
  data: apiContentsResponse,
  status,
  refresh,
} = await useAsyncData<ApiPaginatedResponse<ContentResource> | null>(
  tagContentsAsyncKey,
  async () => {
    const activeKey = tagContentsAsyncKey.value
    const prevContents = getPreservedAsyncData<ApiPaginatedResponse<ContentResource>>(
      nuxtApp,
      activeKey,
      isValidPaginatedContents
    )
    if (import.meta.client) lastContentsClientFetchAt = Date.now()
    try {
      const res = await api.getContents(queryParams.value)
      if (isUnmodifiedEmptyResponse(res) && prevContents) {
        isOffline.value = false
        contentsNotFound.value = false
        contentsLoaded.value = true
        return prevContents
      }
      isOffline.value = false
      contentsNotFound.value = false
      contentsLoaded.value = true
      rememberPreservedAsyncData(nuxtApp, activeKey, res, isValidPaginatedContents)
      return res
    } catch (err) {
      const fallback = resolveAsyncDataErrorFallback<ApiPaginatedResponse<ContentResource>>(
        err,
        nuxtApp,
        activeKey,
        isValidPaginatedContents
      )
      if (fallback.preserved && fallback.data) {
        isOffline.value = false
        contentsNotFound.value = false
        contentsLoaded.value = true
        return fallback.data
      }
      if (fallback.notFound) {
        isOffline.value = false
        contentsNotFound.value = true
        contentsLoaded.value = true
        return null
      }
      isOffline.value = true
      contentsNotFound.value = false
      contentsLoaded.value = false
      return null
    }
  },
  {
    watch: [queryParams],
  }
)

const hasCurrentContentsPayload = computed(() =>
  Boolean(
    getPreservedAsyncData<ApiPaginatedResponse<ContentResource>>(
      nuxtApp,
      tagContentsAsyncKey.value,
      (r) => isValidPaginatedContents(r) && r.data.length > 0
    )
  )
)

if (Array.isArray(apiContentsResponse.value?.data)) {
  contentsLoaded.value = true
  rememberPreservedAsyncData(
    nuxtApp,
    tagContentsAsyncKey.value,
    apiContentsResponse.value,
    isValidPaginatedContents
  )
}

const displayedContents = computed<ContentResource[]>(() => {
  if (Array.isArray(apiContentsResponse.value?.data)) {
    const list = [...apiContentsResponse.value.data]
    if (currentSort.value === '-views_count') {
      list.sort((a, b) => Number(b.views_count || 0) - Number(a.views_count || 0))
    }
    return list
  }
  return []
})

// Evitar Soft-404 en etiquetas inexistentes sin publicaciones asociadas
if (
  import.meta.server &&
  !isOffline.value &&
  tagsLoaded.value &&
  contentsLoaded.value &&
  !matchedTag.value &&
  displayedContents.value.length === 0
) {
  throw createError({
    statusCode: 404,
    statusMessage: `Etiqueta "#${tagSlug.value}" no encontrada en ${platform.value.name}`,
    fatal: true,
  })
}

const checkClientTagExists = () => {
  if (!import.meta.client || isOffline.value) return
  if (contentsNotFound.value && status.value !== 'pending' && !currentType.value) {
    showError({
      statusCode: 404,
      statusMessage: `Etiqueta "#${tagSlug.value}" no encontrada en ${platform.value.name}`,
      fatal: false,
    })
    return
  }
  if (tagsNetworkError.value) return
  if (tagsStatus.value === 'pending' || status.value === 'pending') return
  if (!tagsLoaded.value || !contentsLoaded.value) return
  if (!matchedTag.value && displayedContents.value.length === 0 && !currentType.value) {
    showError({
      statusCode: 404,
      statusMessage: `Etiqueta "#${tagSlug.value}" no encontrada en ${platform.value.name}`,
      fatal: false,
    })
  }
}

watch(
  [
    tagSlug,
    tagsLoaded,
    contentsLoaded,
    contentsNotFound,
    () => tagsStatus.value,
    () => status.value,
  ],
  () => {
    checkClientTagExists()
  }
)

const paginationMeta = computed(() => {
  if (apiContentsResponse.value?.meta) {
    return apiContentsResponse.value.meta
  }
  return {
    total: displayedContents.value.length,
    per_page: 12,
    current_page: currentPage.value,
    last_page: 1,
    from: displayedContents.value.length > 0 ? 1 : 0,
    to: displayedContents.value.length,
  }
})

const getCardHref = (item: ContentResource): string => {
  return resolveContentHref(item, platform.value.slug)
}

const getCardBadge = (item: ContentResource): string => {
  return extractPrimaryCategory(item)?.name || item.type?.name || (isNews.value ? 'Noticia' : 'Guía')
}

let isComponentUnmounted = false

onMounted(async () => {
  await waitForHydrationComplete(nuxtApp)
  if (isComponentUnmounted) return
  const tasks: Promise<any>[] = []
  if (Date.now() - lastTagsClientFetchAt > 3000) tasks.push(refreshTags())
  if (Date.now() - lastPlatformClientFetchAt > 3000) tasks.push(refreshPlatformInfo())
  if (Date.now() - lastContentsClientFetchAt > 3000) tasks.push(refresh())
  if (tasks.length > 0) {
    await Promise.all(tasks)
  }
  if (!isComponentUnmounted) {
    checkClientTagExists()
  }
})

onUnmounted(() => {
  isComponentUnmounted = true
})

// Metadatos SEO Dinámicos unificados con useSeoEngine
useSeoEngine(() => ({
  title: `Publicaciones etiquetadas con #${currentTag.value.slug}`,
  description: `Colección de ${isNews.value ? 'noticias y actualidad' : 'guías técnicas, manuales y tutoriales'} relacionados con #${currentTag.value.name} en ${platform.value.name}.`,
  canonicalUrl: `https://${platform.value.domain}/etiqueta/${tagSlug.value}`,
  imageUrl: isNews.value ? '/assets/img/covers/hero_news.webp' : '/assets/img/covers/cover_guias.webp',
  breadcrumbs: [
    { name: 'Inicio', url: '/' },
    { name: isNews.value ? 'Noticias' : 'Catálogo', url: isNews.value ? '/' : '/guias' },
    { name: `#${currentTag.value.slug}`, url: `/etiqueta/${tagSlug.value}` },
  ],
}))
</script>

<template>
  <div class="min-h-screen py-8">
    <div class="max-w-7xl mx-auto px-4 lg:px-8 space-y-8">

      <!-- 1. BREADCRUMBS -->
      <nav class="flex items-center gap-2 text-xs font-mono text-slate-400" aria-label="Ruta de navegación">
        <NuxtLink to="/" class="transition-colors" :class="isNews ? 'hover:text-orange-400' : 'hover:text-emerald-400'">Inicio</NuxtLink>
        <span aria-hidden="true">/</span>
        <NuxtLink :to="isNews ? '/' : '/guias'" class="transition-colors" :class="isNews ? 'hover:text-orange-400' : 'hover:text-emerald-400'">
          {{ isNews ? 'Noticias' : 'Etiquetas' }}
        </NuxtLink>
        <span aria-hidden="true">/</span>
        <span class="font-bold" :class="isNews ? 'text-orange-400' : 'text-emerald-400'">#{{ currentTag.slug }}</span>
      </nav>

      <!-- 2. CABECERA HERO DEL TAG -->
      <section class="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 p-6 sm:p-10 shadow-2xl space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div class="space-y-3">
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono font-bold"
              :class="isNews ? 'bg-orange-500/10 border border-orange-500/20 text-orange-400' : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'"
            >
              <span aria-hidden="true">🏷️</span> Taxonomía Transversal
            </div>

            <h1 class="font-heading font-black text-3xl sm:text-5xl text-white tracking-tight flex items-center gap-3">
              <span :class="isNews ? 'text-orange-400' : 'text-emerald-400'">#{{ currentTag.slug }}</span>
            </h1>

            <p class="text-slate-300 text-sm max-w-3xl leading-relaxed">
              Colección completa de {{ isNews ? 'noticias de actualidad, lanzamientos y análisis' : 'manuales prácticos, comandos de terminal y artículos técnicos' }} vinculados a la etiqueta <strong>#{{ currentTag.name }}</strong>.
            </p>
          </div>

          <div class="flex items-center gap-3 sm:self-center shrink-0">
            <div class="px-5 py-3 rounded-2xl bg-slate-950 border border-slate-800 text-center font-mono shadow-sm">
              <span class="block text-2xl sm:text-3xl font-black" :class="isNews ? 'text-orange-400' : 'text-emerald-400'">
                {{ paginationMeta.total }}
              </span>
              <span class="text-[10px] text-slate-400 uppercase tracking-wider">
                {{ isNews ? 'Noticias' : 'Publicaciones' }}
              </span>
            </div>
          </div>
        </div>

        <!-- SELECTOR DE ETIQUETAS POPULARES -->
        <div v-if="popularTags.length > 0" class="pt-4 border-t border-slate-800/80 space-y-2">
          <div class="text-[11px] font-mono text-slate-400 uppercase tracking-wider font-semibold">
            Etiquetas populares:
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              v-for="t in popularTags"
              :key="t.slug"
              type="button"
              @click="navigateToTag(t.slug)"
              class="px-3 py-1 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer"
              :class="t.slug === tagSlug
                ? (isNews ? 'bg-orange-500 text-black shadow-md' : 'bg-emerald-500 text-black shadow-md')
                : 'bg-slate-950 text-slate-300 hover:text-white border border-slate-800 hover:border-slate-700'"
            >
              #{{ t.name }}<span v-if="showTagCounts" class="opacity-75 text-[10px]"> ({{ t.contents_count || 0 }})</span>
            </button>
          </div>
        </div>
      </section>

      <!-- 3. BARRA DE HERRAMIENTAS Y ORDEN -->
      <section class="flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-950/70 p-4 rounded-2xl border border-slate-800" aria-label="Filtros por tipo y orden">
        <div v-if="!isNews" class="flex flex-wrap items-center gap-2">
          <span class="text-xs font-mono text-slate-400">Tipo:</span>
          <button
            v-for="t in contentTypes"
            :key="t.slug"
            type="button"
            @click="setType(t.slug)"
            class="px-2.5 py-1 rounded-lg text-xs font-mono transition-colors cursor-pointer"
            :class="currentType === t.slug ? 'bg-slate-800 text-white font-bold' : 'text-slate-400 hover:text-white'"
          >
            {{ t.name }}
          </button>
        </div>
        <div v-else class="text-xs font-mono text-slate-400">
          Mostrando noticias con <strong class="text-orange-400">#{{ currentTag.slug }}</strong>
        </div>

        <div class="flex items-center gap-3 text-xs text-slate-400">
          <span class="font-mono text-slate-400 text-[11px]">
            {{ paginationMeta.total }} resultados
          </span>
          <label for="tag-sort-select">Ordenar:</label>
          <div class="relative">
            <select
              id="tag-sort-select"
              :value="currentSort"
              @change="setSort(($event.target as HTMLSelectElement).value)"
              class="bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 pr-8 text-xs text-slate-200 focus:outline-none appearance-none font-medium cursor-pointer"
              :class="isNews ? 'focus:border-orange-500' : 'focus:border-emerald-500'"
            >
              <option value="-published_at">Más recientes</option>
              <option value="published_at">Más antiguos</option>
              <option value="-views_count">Más leídos / Populares</option>
              <option value="title">Alfabético (A-Z)</option>
              <option value="-title">Alfabético (Z-A)</option>
            </select>
            <Icon name="lucide:chevron-down" class="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      </section>

      <!-- 4. GRID DE TARJETAS -->
      <section aria-label="Publicaciones con la etiqueta">

        <!-- SKELETON LOADING -->
        <div v-if="status === 'pending' && !hasCurrentContentsPayload" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <div v-for="i in 6" :key="i" class="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4 animate-pulse">
            <div class="h-4 w-20 bg-slate-800 rounded"></div>
            <div class="h-6 w-3/4 bg-slate-800 rounded"></div>
            <div class="h-16 w-full bg-slate-800 rounded"></div>
          </div>
        </div>

        <!-- ESTADO VACÍO -->
        <div
          v-else-if="displayedContents.length === 0"
          class="rounded-3xl border border-slate-800 bg-slate-950 p-12 text-center space-y-4 shadow-xl"
        >
          <div class="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-900 border border-slate-800 text-3xl" aria-hidden="true">
            🏷️
          </div>
          <h2 class="font-heading text-xl font-bold text-white">
            {{
              isOffline
                ? 'No se pudo consultar la API'
                : isNews
                  ? `Todavía no hay noticias con la etiqueta #${currentTag.slug}`
                  : `No hay publicaciones con la etiqueta #${currentTag.slug}`
            }}
          </h2>
          <p class="text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
            <template v-if="isOffline">
              Verifica la conexión e inténtalo de nuevo.
            </template>
            <template v-else-if="isSharedNewsPortal && (matchedTag?.contents_count ?? 0) > 0">
              Las publicaciones etiquetadas con <strong>#{{ currentTag.slug }}</strong> corresponden a guías y manuales disponibles en el portal principal (laguialinux.com).
            </template>
            <template v-else>
              Actualmente no hay contenidos publicados con esta etiqueta o el filtro seleccionado no coincide con ningún resultado.
            </template>
          </p>
          <div class="flex flex-wrap items-center justify-center gap-3">
            <button
              v-if="isOffline"
              type="button"
              @click="refresh()"
              class="inline-block px-5 py-2.5 rounded-xl font-mono text-xs font-bold uppercase tracking-wider transition-all shadow-md cursor-pointer"
              :class="isNews ? 'bg-orange-500 hover:bg-orange-400 text-black' : 'bg-emerald-500 hover:bg-emerald-400 text-black'"
            >
              Reintentar
            </button>
            <template v-else>
              <a
                v-if="isSharedNewsPortal && (matchedTag?.contents_count ?? 0) > 0"
                :href="guidesPortalTagUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-block px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-bold uppercase tracking-wider transition-all shadow-md"
              >
                Ver guías en laguialinux.com ↗
              </a>
              <NuxtLink
                :to="isNews ? '/' : '/guias'"
                class="inline-block px-5 py-2.5 rounded-xl font-mono text-xs font-bold uppercase tracking-wider transition-all shadow-md cursor-pointer"
                :class="isNews ? 'bg-orange-500 hover:bg-orange-400 text-black' : 'bg-emerald-500 hover:bg-emerald-400 text-black'"
              >
                {{ isNews ? 'Volver a portada de noticias' : 'Ver catálogo general de guías' }}
              </NuxtLink>
            </template>
          </div>
        </div>

        <!-- GRID DE TARJETAS -->
        <div v-else class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <article
            v-for="content in displayedContents"
            :key="content.id"
            class="group rounded-2xl border border-slate-800 bg-slate-950/80 p-6 flex flex-col justify-between transition-all duration-300 hover:border-emerald-500/50 hover:shadow-xl hover:shadow-emerald-950/20"
            :class="{ 'hover:border-orange-500/50 hover:shadow-orange-950/20': isNews }"
          >
            <div class="space-y-3">
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="px-2.5 py-0.5 rounded-md font-mono text-[11px] font-bold border"
                  :class="isNews
                    ? 'bg-orange-500/15 border-orange-500/30 text-orange-400'
                    : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'"
                >
                  {{ getCardBadge(content) }}
                </span>

                <div class="flex items-center gap-2 font-mono text-[11px] text-slate-400">
                  <span>⏱ {{ estimateReadingLabel(content) }}</span>
                  <span>&bull;</span>
                  <span>📑 {{ content.pages_count || 1 }} pág.</span>
                </div>
              </div>

              <h2 class="font-heading text-lg font-bold text-white transition-colors leading-snug line-clamp-2"
                :class="isNews ? 'group-hover:text-orange-400' : 'group-hover:text-emerald-400'"
              >
                <a v-if="isExternalHref(getCardHref(content))" :href="getCardHref(content)">
                  {{ content.title }}
                </a>
                <NuxtLink v-else :to="getCardHref(content)">
                  {{ content.title }}
                </NuxtLink>
              </h2>

              <p class="text-xs text-slate-400 leading-relaxed line-clamp-3">
                {{ content.excerpt || content.seo_description }}
              </p>
            </div>

            <div class="pt-4 mt-4 border-t border-slate-800/80 flex items-center justify-between gap-2">
              <div class="flex flex-wrap gap-1 max-w-[65%]">
                <template v-if="extractContentTags(content).length > 0">
                  <NuxtLink
                    v-for="t in extractContentTags(content).slice(0, 3)"
                    :key="t.slug"
                    :to="`/etiqueta/${t.slug}`"
                    class="text-[10px] font-mono text-slate-400 hover:text-white transition-colors"
                    :class="t.slug.toLowerCase() === tagSlug.toLowerCase()
                      ? (isNews ? 'text-orange-400 font-bold' : 'text-emerald-400 font-bold')
                      : ''"
                  >
                    #{{ t.slug }}
                  </NuxtLink>
                </template>
                <span v-else class="text-[11px] font-mono text-slate-400">
                  {{ formatDate(content.published_at) }}
                </span>
              </div>

              <a
                v-if="isExternalHref(getCardHref(content))"
                :href="getCardHref(content)"
                class="inline-flex items-center gap-1 font-mono text-xs font-bold uppercase tracking-wider transition-colors"
                :class="isNews ? 'text-orange-400 hover:text-orange-300' : 'text-emerald-400 hover:text-emerald-300'"
              >
                <span>Leer</span>
                <Icon name="lucide:arrow-right" class="h-3.5 w-3.5" />
              </a>
              <NuxtLink
                v-else
                :to="getCardHref(content)"
                class="inline-flex items-center gap-1 font-mono text-xs font-bold uppercase tracking-wider transition-colors"
                :class="isNews ? 'text-orange-400 hover:text-orange-300' : 'text-emerald-400 hover:text-emerald-300'"
              >
                <span>Leer</span>
                <Icon name="lucide:arrow-right" class="h-3.5 w-3.5" />
              </NuxtLink>
            </div>
          </article>
        </div>

      </section>

      <!-- 5. PAGINACIÓN -->
      <nav
        v-if="paginationMeta.last_page > 1"
        aria-label="Paginación de etiquetas"
        class="flex items-center justify-center gap-2 pt-6 pb-12"
      >
        <button
          type="button"
          :disabled="paginationMeta.current_page <= 1"
          @click="setPage(paginationMeta.current_page - 1)"
          class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition-colors disabled:opacity-30 disabled:cursor-not-allowed font-mono cursor-pointer"
        >
          &larr; Anterior
        </button>

        <span class="text-xs font-mono text-slate-400 px-3">
          Página {{ paginationMeta.current_page }} de {{ paginationMeta.last_page }}
        </span>

        <button
          type="button"
          :disabled="paginationMeta.current_page >= paginationMeta.last_page"
          @click="setPage(paginationMeta.current_page + 1)"
          class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition-colors disabled:opacity-30 disabled:cursor-not-allowed font-mono cursor-pointer"
        >
          Siguiente &rarr;
        </button>
      </nav>

    </div>
  </div>
</template>
