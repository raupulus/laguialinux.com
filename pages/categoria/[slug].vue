<script setup lang="ts">
import type {
  ApiPaginatedResponse,
  ApiResponse,
  CategoryResource,
  CollectionQueryParams,
  ContentResource,
  SubcategoryResource,
  TagResource,
} from '~/types'
import {
  estimateReadingLabel,
  extractContentTags,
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

const isOrangeTheme = computed(() => platform.value.themeAccent === 'orange' || isNews.value)
const isSharedNewsPortal = computed(
  () => isNews.value && platform.value.apiPlatformSlug !== 'news'
)

// =============================================================================
// 1. Identificación y Validación de la Categoría Raíz (o Subcategoría Directa)
// =============================================================================
const categorySlug = computed(() => {
  try {
    return decodeURIComponent(String(route.params.slug || ''))
  } catch {
    return String(route.params.slug || '')
  }
})

const categoriesLoaded = ref(false)
const categoriesNetworkError = ref(false)
const contentsNotFound = ref(false)
let lastCategoriesClientFetchAt = 0
let lastContentsClientFetchAt = 0
let lastTagsClientFetchAt = 0

const categoryTreeAsyncKey = `category-tree-${platform.value.slug}`
const isValidCategoriesResponse = (
  candidate: unknown
): candidate is ApiResponse<CategoryResource[]> =>
  Boolean(candidate && typeof candidate === 'object' && Array.isArray((candidate as any).data))

const {
  data: categoriesResponse,
  status: categoriesStatus,
  refresh: refreshCategories,
} = await useAsyncData<ApiResponse<CategoryResource[]> | null>(
  categoryTreeAsyncKey,
  async () => {
    const prevCategories = getPreservedAsyncData<ApiResponse<CategoryResource[]>>(
      nuxtApp,
      categoryTreeAsyncKey,
      isValidCategoriesResponse
    )
    if (import.meta.client) lastCategoriesClientFetchAt = Date.now()
    try {
      const res = await api.getCategories()
      if (isUnmodifiedEmptyResponse(res) && prevCategories) {
        categoriesLoaded.value = true
        categoriesNetworkError.value = false
        return prevCategories
      }
      categoriesLoaded.value = true
      categoriesNetworkError.value = false
      rememberPreservedAsyncData(nuxtApp, categoryTreeAsyncKey, res, isValidCategoriesResponse)
      return res
    } catch (err) {
      const fallback = resolveAsyncDataErrorFallback<ApiResponse<CategoryResource[]>>(
        err,
        nuxtApp,
        categoryTreeAsyncKey,
        isValidCategoriesResponse
      )
      categoriesNetworkError.value = !fallback.notFound
      if (fallback.preserved && fallback.data) {
        categoriesLoaded.value = true
        return fallback.data
      }
      categoriesLoaded.value = fallback.notFound
      return null
    }
  }
)

if (Array.isArray(categoriesResponse.value?.data)) {
  categoriesLoaded.value = true
  rememberPreservedAsyncData(
    nuxtApp,
    categoryTreeAsyncKey,
    categoriesResponse.value,
    isValidCategoriesResponse
  )
}

const allCategories = computed<CategoryResource[]>(() => {
  if (Array.isArray(categoriesResponse.value?.data)) {
    return categoriesResponse.value.data
  }
  return []
})

const resolvedCategoryMatch = computed<{
  root: CategoryResource
  directSub?: SubcategoryResource
} | null>(() => {
  const slug = categorySlug.value.toLowerCase()
  if (!slug) return null

  const rootMatch = allCategories.value.find((c) => c.slug.toLowerCase() === slug)
  if (rootMatch) return { root: rootMatch }

  for (const cat of allCategories.value) {
    const sub = (cat.subcategories || []).find((s) => s.slug.toLowerCase() === slug)
    if (sub) {
      return { root: cat, directSub: sub }
    }
  }

  return null
})

const currentCategory = computed<CategoryResource | undefined>(() => {
  return resolvedCategoryMatch.value?.root
})

// En SSR/prerender, si la API devolvió el árbol y no existe la categoría, emitir 404
if (import.meta.server && categoriesLoaded.value && !resolvedCategoryMatch.value) {
  throw createError({
    statusCode: 404,
    statusMessage: `Categoría "${categorySlug.value}" no encontrada en ${platform.value.name}`,
    fatal: true,
  })
}

const subcategories = computed<SubcategoryResource[]>(() => {
  return currentCategory.value?.subcategories || []
})

const activeSubcategorySlug = computed(() => {
  return (route.query.subcategoria as string) || resolvedCategoryMatch.value?.directSub?.slug || ''
})

const activeSubcategory = computed<SubcategoryResource | undefined>(() => {
  if (!activeSubcategorySlug.value) return undefined
  return subcategories.value.find((s) => s.slug === activeSubcategorySlug.value)
})

// =============================================================================
// 2. Parámetros de Consulta Reactivos y Estado de Filtros
// =============================================================================
const currentPage = computed(() => {
  const raw = Number(route.query.page)
  if (!Number.isFinite(raw) || isNaN(raw)) return 1
  const intVal = Math.floor(raw)
  return intVal > 0 ? intVal : 1
})
const currentSort = computed(() => (route.query.sort as string) || '-published_at')
const searchQuery = computed(() => (route.query.q as string) || '')

const localSearchInput = ref(searchQuery.value)
let searchTimer: ReturnType<typeof setTimeout> | null = null

watch(searchQuery, (newVal) => {
  if (newVal !== localSearchInput.value) {
    localSearchInput.value = newVal
  }
})

const handleSearch = (query: string) => {
  localSearchInput.value = query
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    updateQuery({ q: query.trim() || undefined, page: 1 })
  }, 300)
}

const clearSearch = () => {
  localSearchInput.value = ''
  if (searchTimer) clearTimeout(searchTimer)
  updateQuery({ q: undefined, page: 1 })
}

const targetCategoryPath = computed(() => {
  const rootSlug = currentCategory.value?.slug || categorySlug.value
  return `/categoria/${rootSlug}`
})

const updateQuery = (newParams: Record<string, any>) => {
  const current = { ...route.query }
  const merged: Record<string, any> = { ...current, ...newParams }

  if (!merged.page || merged.page === 1) delete merged.page
  if (!merged.subcategoria) delete merged.subcategoria
  if (!merged.q) delete merged.q
  if (merged.sort === '-published_at') delete merged.sort

  router.push({
    path: targetCategoryPath.value,
    query: merged,
  })
}

const setSubcategory = (slug: string | null) => {
  updateQuery({
    subcategoria: slug || undefined,
    page: 1,
  })
}

const toggleSubcategory = (slug: string) => {
  if (activeSubcategorySlug.value === slug) {
    setSubcategory(null)
  } else {
    setSubcategory(slug)
  }
}

const handleSort = (sortVal: string) => {
  updateQuery({ sort: sortVal, page: 1 })
}

const setPage = (pageNumber: number) => {
  if (pageNumber < 1) return
  updateQuery({ page: pageNumber })
  if (import.meta.client) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

const resetCategoryFilters = () => {
  localSearchInput.value = ''
  router.push({ path: targetCategoryPath.value, query: {} })
}

const isDropdownOpen = ref(false)
const toggleDropdown = () => {
  isDropdownOpen.value = !isDropdownOpen.value
}
const closeDropdown = () => {
  isDropdownOpen.value = false
}

// =============================================================================
// 3. Consulta de Contenidos 100% desde API V2
// =============================================================================
const isOffline = ref(false)

const queryParams = computed<CollectionQueryParams>(() => {
  const targetCategory =
    activeSubcategorySlug.value || currentCategory.value?.slug || categorySlug.value
  const p: CollectionQueryParams = {
    category: targetCategory,
    page: currentPage.value,
    per_page: 10,
    sort: currentSort.value,
  }
  if (isNews.value) p.type = 'news'
  if (searchQuery.value) p.q = searchQuery.value
  return p
})

const categoryContentsAsyncKey = computed(
  () =>
    `category-contents:${platform.value.slug}:${categorySlug.value.toLowerCase()}:${(route.query.subcategoria as string) || ''}:${currentPage.value}:${currentSort.value}:${searchQuery.value}`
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
  categoryContentsAsyncKey,
  async () => {
    const activeKey = categoryContentsAsyncKey.value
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
        return prevContents
      }
      isOffline.value = false
      contentsNotFound.value = false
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
        return fallback.data
      }
      contentsNotFound.value = fallback.notFound
      isOffline.value = !fallback.notFound
      return null
    }
  },
  {
    watch: [queryParams],
  }
)

if (isValidPaginatedContents(apiContentsResponse.value)) {
  rememberPreservedAsyncData(nuxtApp, categoryContentsAsyncKey.value, apiContentsResponse.value)
}

const hasCurrentContentsPayload = computed(() =>
  Boolean(
    getPreservedAsyncData<ApiPaginatedResponse<ContentResource>>(
      nuxtApp,
      categoryContentsAsyncKey.value,
      (r) => isValidPaginatedContents(r) && r.data.length > 0
    )
  )
)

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

const checkClientCategoryExists = () => {
  if (!import.meta.client) return
  if (
    contentsNotFound.value &&
    status.value !== 'pending' &&
    !activeSubcategorySlug.value &&
    !searchQuery.value
  ) {
    showError({
      statusCode: 404,
      statusMessage: `Categoría "${categorySlug.value}" no encontrada en ${platform.value.name}`,
      fatal: false,
    })
    return
  }
  if (categoriesStatus.value === 'pending' || !categoriesLoaded.value) return
  if (!resolvedCategoryMatch.value && !categoriesNetworkError.value) {
    showError({
      statusCode: 404,
      statusMessage: `Categoría "${categorySlug.value}" no encontrada en ${platform.value.name}`,
      fatal: false,
    })
  }
}

watch(
  [categorySlug, categoriesLoaded, contentsNotFound, () => categoriesStatus.value, () => status.value],
  () => {
    checkClientCategoryExists()
  }
)

const apiCategoriesTypeScoped = computed(() => {
  const meta = (categoriesResponse.value as any)?.meta
  return Boolean(meta?.type || meta?.filtered_by_type)
})

const rootCategoryTotalsBySlug = reactive<Record<string, number>>({})

const rootCategoryRealTotal = computed<number | null>(() => {
  const slug = (currentCategory.value?.slug || categorySlug.value).toLowerCase()
  if (!slug) return null
  return typeof rootCategoryTotalsBySlug[slug] === 'number' ? rootCategoryTotalsBySlug[slug] : null
})

watch(
  [apiContentsResponse, activeSubcategorySlug, searchQuery, currentCategory, categorySlug],
  () => {
    if (!activeSubcategorySlug.value && !searchQuery.value) {
      const total = apiContentsResponse.value?.meta?.total
      const slug = (currentCategory.value?.slug || categorySlug.value).toLowerCase()
      if (slug && typeof total === 'number') {
        rootCategoryTotalsBySlug[slug] = total
      }
    }
  },
  { immediate: true }
)

// Indica si `contents_count` del árbol de categorías coincide con el tipo del portal activo
const hasReliableSubcategoryCounts = computed<boolean>(() => {
  if (!isSharedNewsPortal.value || apiCategoriesTypeScoped.value) return true
  if (rootCategoryRealTotal.value === null || !currentCategory.value) return false
  return Number(currentCategory.value.contents_count ?? -1) === rootCategoryRealTotal.value
})

const allPillCount = computed<number | null>(() => {
  if (!isSharedNewsPortal.value || apiCategoriesTypeScoped.value) {
    return rootCategoryRealTotal.value ?? currentCategory.value?.contents_count ?? 0
  }
  return rootCategoryRealTotal.value
})

const visibleSubcategories = computed<SubcategoryResource[]>(() => {
  if (isSharedNewsPortal.value && rootCategoryRealTotal.value === 0 && !activeSubcategorySlug.value) {
    return []
  }
  if (hasReliableSubcategoryCounts.value) {
    const withItems = subcategories.value.filter(
      (s) => s.contents_count === undefined || Number(s.contents_count) > 0 || s.slug === activeSubcategorySlug.value
    )
    if (withItems.length > 0) return withItems
  }
  return subcategories.value
})

const guidesPortalCategoryUrl = computed(() => {
  const rootSlug = currentCategory.value?.slug || categorySlug.value
  const subQuery = activeSubcategorySlug.value
    ? `?subcategoria=${encodeURIComponent(activeSubcategorySlug.value)}`
    : ''
  return `https://${GUIDES_CANONICAL_DOMAIN}/categoria/${rootSlug}${subQuery}`
})

const paginationMeta = computed(() => {
  if (apiContentsResponse.value?.meta) {
    return apiContentsResponse.value.meta
  }
  return {
    total: displayedContents.value.length,
    per_page: 10,
    current_page: currentPage.value,
    last_page: 1,
    from: displayedContents.value.length > 0 ? 1 : 0,
    to: displayedContents.value.length,
  }
})

// =============================================================================
// 4. Nube de Etiquetas Real desde API V2
// =============================================================================
const categoryTagsAsyncKey = `tags-${platform.value.slug}`
const isValidTagsResponse = (candidate: unknown): candidate is ApiResponse<TagResource[]> =>
  Boolean(candidate && typeof candidate === 'object' && Array.isArray((candidate as any).data))

const { data: tagsResponse, refresh: refreshTags } = await useAsyncData<
  ApiResponse<TagResource[]> | null
>(categoryTagsAsyncKey, async () => {
  const prevTags = getPreservedAsyncData<ApiResponse<TagResource[]>>(
    nuxtApp,
    categoryTagsAsyncKey,
    isValidTagsResponse
  )
  if (import.meta.client) lastTagsClientFetchAt = Date.now()
  try {
    const res = await api.getTags()
    if (isUnmodifiedEmptyResponse(res) && prevTags) return prevTags
    rememberPreservedAsyncData(nuxtApp, categoryTagsAsyncKey, res, isValidTagsResponse)
    return res
  } catch (err) {
    const fallback = resolveAsyncDataErrorFallback<ApiResponse<TagResource[]>>(
      err,
      nuxtApp,
      categoryTagsAsyncKey,
      isValidTagsResponse
    )
    return fallback.data
  }
})

if (isValidTagsResponse(tagsResponse.value)) {
  rememberPreservedAsyncData(nuxtApp, categoryTagsAsyncKey, tagsResponse.value)
}

const apiTagsTypeScoped = computed(() => {
  const meta = (tagsResponse.value as any)?.meta
  return Boolean(meta?.type || meta?.filtered_by_type)
})

const showTagCloudCounts = computed(() => !isSharedNewsPortal.value || apiTagsTypeScoped.value)

const tags = computed<TagResource[]>(() => {
  if (Array.isArray(tagsResponse.value?.data)) {
    const list = tagsResponse.value.data
    const withContents = list.filter((t) => Number(t.contents_count || 0) > 0)
    const source = withContents.length > 0 ? withContents : list
    return [...source]
      .sort((a, b) => (b.contents_count || 0) - (a.contents_count || 0))
      .slice(0, 24)
  }
  return []
})

const getWeightedTagClasses = (count: number) => {
  if (count >= 24) {
    return isOrangeTheme.value
      ? 'text-base font-bold text-orange-300 bg-orange-950/40 border border-orange-500/50 shadow-sm'
      : 'text-base font-bold text-emerald-300 bg-emerald-950/40 border border-emerald-500/50 shadow-sm'
  }
  if (count >= 15) {
    return isOrangeTheme.value
      ? 'text-sm font-semibold text-orange-400 bg-orange-950/30 border border-orange-800/40'
      : 'text-sm font-semibold text-emerald-400 bg-emerald-950/30 border border-emerald-800/40'
  }
  if (count >= 8) {
    return 'text-xs font-medium text-slate-300 bg-slate-900 border border-slate-700'
  }
  return 'text-xs font-normal text-slate-400 bg-slate-900/80 border border-slate-800'
}

// =============================================================================
// 5. Suscripción Real al Boletín (API V2 /newsletter/subscribe)
// =============================================================================
const newsletterEmail = ref('')
const newsletterPrivacy = ref(false)
const newsletterStatus = ref<'idle' | 'submitting' | 'success' | 'error'>('idle')
const newsletterFeedback = ref('')

const handleNewsletterSubmit = async () => {
  const email = newsletterEmail.value.trim()
  if (!email) return
  if (!newsletterPrivacy.value) {
    newsletterStatus.value = 'error'
    newsletterFeedback.value = 'Debes aceptar la política de privacidad para suscribirte.'
    return
  }
  newsletterStatus.value = 'submitting'
  newsletterFeedback.value = ''
  try {
    await api.postNewsletterSubscription({ email, privacy_accepted: true })
    newsletterStatus.value = 'success'
    newsletterFeedback.value = 'Revisa tu correo para confirmar la suscripción.'
    newsletterEmail.value = ''
    newsletterPrivacy.value = false
  } catch (err: any) {
    newsletterStatus.value = 'error'
    newsletterFeedback.value =
      err?.message || 'No se pudo procesar la suscripción en este momento.'
  }
}

const getItemHref = (item: ContentResource): string => {
  return resolveContentHref(item, platform.value.slug)
}

let isComponentUnmounted = false

onMounted(async () => {
  await waitForHydrationComplete(nuxtApp)
  if (isComponentUnmounted) return
  if (Date.now() - lastCategoriesClientFetchAt > 3000) {
    await refreshCategories()
  }
  if (isComponentUnmounted) return
  checkClientCategoryExists()
  if (Date.now() - lastContentsClientFetchAt > 3000) {
    await refresh()
  }
  if (isComponentUnmounted) return
  checkClientCategoryExists()
  if (Date.now() - lastTagsClientFetchAt > 3000) {
    refreshTags()
  }
})

onUnmounted(() => {
  isComponentUnmounted = true
  if (searchTimer) clearTimeout(searchTimer)
})

// =============================================================================
// 6. Metadatos SEO Dinámicos y Marcado Estructurado JSON-LD con useSeoEngine
// =============================================================================
const canonicalCategorySlug = computed(() => currentCategory.value?.slug || categorySlug.value)

useSeoEngine(() => ({
  title: activeSubcategory.value
    ? `${activeSubcategory.value.name} · ${currentCategory.value?.name || 'Categoría'}`
    : currentCategory.value?.name || 'Categoría',
  description:
    activeSubcategory.value?.description ||
    currentCategory.value?.description ||
    (isNews.value
      ? `Noticias de actualidad y novedades sobre ${currentCategory.value?.name || categorySlug.value}`
      : `Guías técnicas y manuales de ${currentCategory.value?.name || categorySlug.value}`),
  canonicalUrl: `https://${platform.value.domain}/categoria/${canonicalCategorySlug.value}`,
  imageUrl:
    currentCategory.value?.urlImageSmall ||
    (isNews.value ? '/assets/img/covers/hero_news.webp' : '/assets/img/covers/cover_guias.webp'),
  imageAlt: `Categoría ${currentCategory.value?.name || categorySlug.value}`,
  type: 'website',
  schemaType: 'BreadcrumbList',
  rssAlternateLinks: [
    {
      title: `RSS ${currentCategory.value?.name || 'Categoría'} · ${platform.value.name}`,
      href: `https://${platform.value.domain}/${canonicalCategorySlug.value}/feed.xml`,
    },
  ],
  breadcrumbs: [
    { name: 'Inicio', url: `https://${platform.value.domain}/` },
    {
      name: isNews.value ? 'Noticias' : 'Categorías',
      url: `https://${platform.value.domain}${isNews.value ? '/' : '/guias'}`,
    },
    {
      name: currentCategory.value?.name || 'Categoría',
      url: `https://${platform.value.domain}/categoria/${canonicalCategorySlug.value}`,
    },
    ...(activeSubcategory.value
      ? [
          {
            name: activeSubcategory.value.name,
            url: `https://${platform.value.domain}/categoria/${canonicalCategorySlug.value}?subcategoria=${activeSubcategory.value.slug}`,
          },
        ]
      : []),
  ],
}))
</script>

<template>
  <div class="min-h-screen py-8">
    <div class="max-w-7xl mx-auto px-4 lg:px-8 space-y-8">

      <!-- 1. BREADCRUMBS EDITORIALES -->
      <nav class="flex items-center gap-2 text-xs font-mono text-slate-400" aria-label="Ruta de navegación">
        <NuxtLink to="/" class="transition-colors" :class="isOrangeTheme ? 'hover:text-orange-400' : 'hover:text-emerald-400'">Inicio</NuxtLink>
        <span aria-hidden="true">/</span>
        <NuxtLink :to="isNews ? '/' : '/guias'" class="transition-colors" :class="isOrangeTheme ? 'hover:text-orange-400' : 'hover:text-emerald-400'">{{ isNews ? 'Noticias' : 'Categorías' }}</NuxtLink>
        <span aria-hidden="true">/</span>
        <span class="text-white font-semibold">{{ currentCategory?.name || categorySlug }}</span>
        <template v-if="activeSubcategory">
          <span aria-hidden="true">/</span>
          <span class="font-bold" :class="isOrangeTheme ? 'text-orange-400' : 'text-emerald-400'">{{ activeSubcategory.name }}</span>
        </template>
      </nav>

      <!-- 2. CABECERA HERO DE CATEGORÍA DINÁMICA -->
      <section
        class="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-r from-slate-900 via-slate-900 to-slate-950 p-6 sm:p-10 shadow-2xl"
      >
        <div
          aria-hidden="true"
          class="absolute -right-8 -bottom-8 opacity-5 font-mono text-9xl font-black select-none pointer-events-none"
          :class="isOrangeTheme ? 'text-orange-400' : 'text-emerald-400'"
        >
          &gt;
        </div>

        <div class="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div class="max-w-3xl space-y-3">
            <div
              class="flex items-center gap-2 text-xs font-mono uppercase tracking-widest font-bold"
              :class="isOrangeTheme ? 'text-orange-400' : 'text-emerald-400'"
            >
              <span
                class="w-2.5 h-2.5 rounded-sm shadow-sm"
                :class="isOrangeTheme ? 'bg-orange-500 shadow-orange-500/50' : 'bg-emerald-500 shadow-emerald-500/50'"
              ></span>
              {{ isNews ? 'Categoría de Noticias y Actualidad' : 'Categoría Técnica Especializada' }}
            </div>

            <h1 class="font-heading font-black text-3xl sm:text-5xl text-white tracking-tight leading-tight">
              {{ activeSubcategory ? activeSubcategory.name : (currentCategory?.name || categorySlug) }}
            </h1>

            <p class="text-slate-300 text-sm sm:text-base leading-relaxed">
              {{ activeSubcategory?.description || currentCategory?.description }}
            </p>
          </div>

          <div class="flex flex-wrap md:flex-col items-start md:items-end gap-2.5 text-xs font-mono shrink-0">
            <span class="px-4 py-2 rounded-2xl bg-slate-950 border border-slate-800 text-slate-200 shadow-sm">
              📊 <strong>{{ paginationMeta.total }}</strong> {{ isNews ? 'Noticias' : 'Publicaciones' }}
            </span>
          </div>
        </div>
      </section>

      <!-- 3. BARRA DE PÍLDORAS DE SUBCATEGORÍAS -->
      <section
        v-if="visibleSubcategories.length > 0"
        class="rounded-2xl border border-slate-800/90 bg-slate-950/80 p-5 shadow-xl backdrop-blur-sm space-y-4"
        aria-label="Subcategorías y especialidades"
      >
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
          <div class="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
            <span>Especialidades y Subtemas</span>
            <span class="px-2 py-0.5 rounded text-[10px] bg-slate-900 border border-slate-800 text-slate-400">
              {{ visibleSubcategories.length }} subtemas disponibles
            </span>
          </div>

          <!-- Selector desplegable compacto para pantallas móviles -->
          <div class="relative sm:hidden">
            <button
              type="button"
              :aria-expanded="isDropdownOpen"
              @click="toggleDropdown"
              class="w-full inline-flex items-center justify-between gap-2.5 px-3 py-1.5 rounded-xl bg-slate-900 text-xs font-mono text-slate-200 border border-slate-700 cursor-pointer"
            >
              <span>{{ activeSubcategory ? activeSubcategory.name : 'Todos los subtemas' }}</span>
              <Icon name="lucide:chevron-down" class="h-3.5 w-3.5 text-slate-400 transition-transform" :class="{ 'rotate-180': isDropdownOpen }" />
            </button>

            <div
              v-if="isDropdownOpen"
              class="absolute right-0 mt-2 w-full bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-30 p-2 space-y-1"
            >
              <button
                type="button"
                @click="setSubcategory(null); closeDropdown()"
                class="w-full text-left p-2 rounded-lg text-xs flex justify-between cursor-pointer"
                :class="!activeSubcategorySlug
                  ? (isOrangeTheme ? 'bg-orange-500/20 text-orange-300 font-bold' : 'bg-emerald-500/20 text-emerald-300 font-bold')
                  : 'text-slate-300 hover:bg-slate-800'"
              >
                <span>Todos los subtemas</span>
                <span v-if="allPillCount !== null">{{ allPillCount }}</span>
              </button>
              <button
                v-for="sub in visibleSubcategories"
                :key="sub.slug"
                type="button"
                @click="setSubcategory(sub.slug); closeDropdown()"
                class="w-full text-left p-2 rounded-lg text-xs flex justify-between cursor-pointer"
                :class="activeSubcategorySlug === sub.slug
                  ? (isOrangeTheme ? 'bg-orange-500/20 text-orange-300 font-bold' : 'bg-emerald-500/20 text-emerald-300 font-bold')
                  : 'text-slate-300 hover:bg-slate-800'"
              >
                <span>{{ sub.name }}</span>
                <span v-if="hasReliableSubcategoryCounts">{{ sub.contents_count ?? 0 }}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2 sm:gap-2.5 overflow-x-auto pb-2 scrollbar-none">
          <button
            type="button"
            @click="setSubcategory(null)"
            class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-mono transition-all duration-200 shrink-0 cursor-pointer"
            :class="!activeSubcategorySlug
              ? (isOrangeTheme
                  ? 'bg-orange-500 text-slate-950 font-bold shadow-md shadow-orange-500/20 border border-orange-400'
                  : 'bg-emerald-500 text-slate-950 font-bold shadow-md shadow-emerald-500/20 border border-emerald-400')
              : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'"
          >
            <Icon name="lucide:layout-grid" class="w-3.5 h-3.5" />
            <span>Todas</span>
            <span
              v-if="allPillCount !== null"
              class="px-1.5 py-0.2 rounded-full text-[10px] font-mono"
              :class="!activeSubcategorySlug ? 'bg-slate-950/20 text-slate-950 font-bold' : 'bg-slate-950 text-slate-400'"
            >
              {{ allPillCount }}
            </span>
          </button>

          <button
            v-for="sub in visibleSubcategories"
            :key="sub.slug"
            type="button"
            @click="toggleSubcategory(sub.slug)"
            class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-mono transition-all duration-200 shrink-0 group cursor-pointer"
            :class="activeSubcategorySlug === sub.slug
              ? (isOrangeTheme
                  ? 'bg-orange-500/15 border border-orange-500/70 text-orange-300 font-bold shadow-sm shadow-orange-500/10 ring-1 ring-orange-500/40'
                  : 'bg-emerald-500/15 border border-emerald-500/70 text-emerald-300 font-bold shadow-sm shadow-emerald-500/10 ring-1 ring-emerald-500/40')
              : (isOrangeTheme
                  ? 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 hover:border-orange-500/40'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 hover:border-emerald-500/40')"
          >
            <Icon
              name="lucide:folder"
              class="w-3.5 h-3.5 shrink-0"
              :class="activeSubcategorySlug === sub.slug
                ? (isOrangeTheme ? 'text-orange-400' : 'text-emerald-400')
                : (isOrangeTheme ? 'text-slate-400 group-hover:text-orange-400' : 'text-slate-400 group-hover:text-emerald-400')"
            />
            <span>{{ sub.name }}</span>
            <span
              v-if="hasReliableSubcategoryCounts && typeof sub.contents_count === 'number'"
              class="px-1.5 py-0.2 rounded-full text-[10px] font-mono shrink-0"
              :class="activeSubcategorySlug === sub.slug
                ? (isOrangeTheme ? 'bg-orange-500/30 text-orange-200 font-bold' : 'bg-emerald-500/30 text-emerald-200 font-bold')
                : 'bg-slate-950 text-slate-400'"
            >
              {{ sub.contents_count }}
            </span>
            <span
              v-if="activeSubcategorySlug === sub.slug"
              class="text-[10px] ml-0.5 opacity-70 hover:opacity-100"
              title="Quitar filtro"
            >
              ✕
            </span>
          </button>
        </div>

        <div v-if="activeSubcategorySlug || searchQuery" class="pt-3 border-t border-slate-800/60 flex flex-wrap items-center gap-2">
          <span class="text-[11px] font-mono uppercase text-slate-400 mr-1">Filtros activos:</span>

          <div
            v-if="activeSubcategory"
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono"
            :class="isOrangeTheme ? 'border-orange-500/30 bg-orange-500/15 text-orange-300' : 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'"
          >
            <span>Subtema: <strong>{{ activeSubcategory.name }}</strong></span>
            <button type="button" aria-label="Quitar subcategoría" @click="setSubcategory(null)" class="ml-1 p-0.5 hover:text-white cursor-pointer">✕</button>
          </div>

          <div v-if="searchQuery" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/15 text-sky-300 text-xs font-mono">
            <span>Buscar: <strong>"{{ searchQuery }}"</strong></span>
            <button type="button" aria-label="Quitar búsqueda" @click="clearSearch" class="ml-1 p-0.5 hover:text-white cursor-pointer">✕</button>
          </div>

          <button
            type="button"
            @click="resetCategoryFilters"
            class="text-xs font-mono text-slate-400 hover:text-white underline ml-2 transition-colors cursor-pointer"
          >
            Limpiar todo
          </button>
        </div>
      </section>

      <!-- 4. DISTRIBUCIÓN PRINCIPAL (FEED IZQUIERDO + SIDEBAR DERECHO) -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

        <!-- 4.1. COLUMNA IZQUIERDA: FEED DE PUBLICACIONES -->
        <div class="lg:col-span-8 space-y-6">

          <!-- TOOLBAR DE BÚSQUEDA Y ORDENACIÓN -->
          <div class="flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-950/60 p-4 rounded-2xl border border-slate-800">
            <div class="relative w-full sm:w-80">
              <label for="category-filter-input" class="sr-only">Filtrar dentro de esta categoría</label>
              <input
                id="category-filter-input"
                type="search"
                :value="localSearchInput"
                @input="handleSearch(($event.target as HTMLInputElement).value)"
                placeholder="Filtrar dentro de esta categoría..."
                class="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-200 placeholder-slate-400 focus:outline-none transition-colors"
                :class="isOrangeTheme ? 'focus:border-orange-500' : 'focus:border-emerald-500'"
              />
              <Icon name="lucide:search" class="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <button
                v-if="localSearchInput"
                type="button"
                aria-label="Limpiar filtro"
                @click="clearSearch"
                class="absolute right-2.5 top-2.5 text-slate-400 hover:text-white text-xs p-0.5 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div class="flex items-center gap-3 text-xs text-slate-400 self-end sm:self-center">
              <span class="font-mono text-slate-400 text-[11px] hidden sm:inline">
                {{ paginationMeta.total }} {{ isNews ? 'noticias disponibles' : 'publicaciones disponibles' }}
              </span>
              <label for="category-sort-select">Ordenar:</label>
              <div class="relative">
                <select
                  id="category-sort-select"
                  :value="currentSort"
                  @change="handleSort(($event.target as HTMLSelectElement).value)"
                  class="bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 pr-8 text-xs text-slate-200 focus:outline-none appearance-none font-medium cursor-pointer"
                  :class="isOrangeTheme ? 'focus:border-orange-500' : 'focus:border-emerald-500'"
                >
                  <option value="-published_at">Más recientes</option>
                  <option value="published_at">Más antiguos</option>
                  <option value="-views_count">Más leídos / populares</option>
                  <option value="title">Alfabético (A-Z)</option>
                  <option value="-title">Alfabético (Z-A)</option>
                </select>
                <Icon name="lucide:chevron-down" class="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          <!-- SKELETON LOADING -->
          <div v-if="status === 'pending' && !hasCurrentContentsPayload" class="space-y-4">
            <div v-for="i in 4" :key="i" class="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-3 animate-pulse">
              <div class="h-4 w-32 bg-slate-800 rounded"></div>
              <div class="h-6 w-2/3 bg-slate-800 rounded"></div>
              <div class="h-12 w-full bg-slate-800 rounded"></div>
            </div>
          </div>

          <!-- ESTADO VACÍO -->
          <div
            v-else-if="displayedContents.length === 0"
            class="p-12 text-center bg-slate-950 border border-slate-800 rounded-2xl space-y-4"
          >
            <div class="text-3xl" aria-hidden="true">🔍</div>
            <h2 class="text-lg font-bold text-white">
              {{
                isOffline
                  ? 'No se pudo consultar la API'
                  : (activeSubcategorySlug || searchQuery)
                    ? (isNews ? 'No se encontraron noticias con estos filtros' : 'No se encontraron publicaciones')
                    : (isNews ? `Todavía no hay noticias en ${currentCategory?.name || categorySlug}` : 'No se encontraron publicaciones')
              }}
            </h2>
            <p class="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              <template v-if="isOffline">
                Revisa la conexión e inténtalo nuevamente.
              </template>
              <template v-else-if="isSharedNewsPortal && !searchQuery && ((activeSubcategory?.contents_count ?? currentCategory?.contents_count ?? 0) > 0)">
                Las publicaciones de esta categoría corresponden a guías y manuales técnicos disponibles en el portal principal (laguialinux.com).
              </template>
              <template v-else>
                No hay publicaciones que coincidan con los filtros activos en esta categoría.
              </template>
            </p>
            <div class="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                v-if="isOffline || activeSubcategorySlug || searchQuery"
                type="button"
                @click="isOffline ? refresh() : resetCategoryFilters()"
                class="px-4 py-2 rounded-xl text-slate-950 font-bold text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer"
                :class="isOrangeTheme ? 'bg-orange-500 hover:bg-orange-400' : 'bg-emerald-600 hover:bg-emerald-500 text-white'"
              >
                {{ isOffline ? 'Reintentar' : 'Restablecer Filtros' }}
              </button>
              <a
                v-if="!isOffline && isSharedNewsPortal && ((activeSubcategory?.contents_count ?? currentCategory?.contents_count ?? 0) > 0)"
                :href="guidesPortalCategoryUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs font-mono uppercase tracking-wider transition-colors"
              >
                Ver guías en laguialinux.com ↗
              </a>
              <NuxtLink
                v-if="!isOffline && isNews && !activeSubcategorySlug && !searchQuery"
                to="/"
                class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs font-mono uppercase tracking-wider transition-colors"
              >
                Ver todas las noticias
              </NuxtLink>
            </div>
          </div>

          <!-- LISTADO DE TARJETAS DE CONTENIDO -->
          <div v-else class="space-y-6">
            <template v-for="(item, index) in displayedContents" :key="item.id">
              <article
                class="bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden transition-all duration-300 group shadow-lg"
                :class="isOrangeTheme ? 'hover:border-orange-500/50' : 'hover:border-emerald-500/50'"
              >
                <div class="p-6">
                  <!-- Metadatos superiores -->
                  <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 mb-3">
                    <span
                      class="px-2.5 py-1 rounded font-semibold border font-mono text-[11px]"
                      :class="isOrangeTheme
                        ? 'bg-orange-500/10 text-orange-400 border-orange-500/20'
                        : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'"
                    >
                      {{ activeSubcategory?.name || currentCategory?.name || item.type?.name || 'Publicación' }}
                    </span>
                    <div class="flex items-center gap-3 font-mono text-[11px]">
                      <span>⏱ {{ estimateReadingLabel(item) }}</span>
                      <span>&bull;</span>
                      <span>📑 {{ item.pages_count || 1 }} pág.</span>
                      <template v-if="(item.views_count ?? 0) > 0">
                        <span>&bull;</span>
                        <span>👁 {{ item.views_count?.toLocaleString('es-ES') }} lecturas</span>
                      </template>
                    </div>
                  </div>

                  <!-- Título -->
                  <h2
                    class="text-xl sm:text-2xl font-bold text-white transition-colors mb-3 leading-snug"
                    :class="isOrangeTheme ? 'group-hover:text-orange-400' : 'group-hover:text-emerald-400'"
                  >
                    <a v-if="isExternalHref(getItemHref(item))" :href="getItemHref(item)">
                      {{ item.title }}
                    </a>
                    <NuxtLink v-else :to="getItemHref(item)">
                      {{ item.title }}
                    </NuxtLink>
                  </h2>

                  <!-- Extracto -->
                  <p class="text-slate-400 text-sm leading-relaxed mb-4">
                    {{ item.excerpt || item.seo_description }}
                  </p>

                  <!-- Footer con etiquetas reales (si vienen) o fecha de publicación -->
                  <div class="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800/80">
                    <div v-if="extractContentTags(item).length > 0" class="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                      <span class="text-slate-400 font-mono text-[11px]">Etiquetas:</span>
                      <NuxtLink
                        v-for="t in extractContentTags(item)"
                        :key="t.slug"
                        :to="`/etiqueta/${t.slug}`"
                        class="px-2 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-800 text-[11px] font-mono transition-colors"
                        :class="isOrangeTheme ? 'hover:border-orange-500/50 hover:text-orange-300' : 'hover:border-emerald-500/50 hover:text-emerald-300'"
                      >
                        #{{ t.slug }}
                      </NuxtLink>
                    </div>
                    <span v-else class="text-xs font-mono text-slate-400">
                      {{ formatDate(item.published_at) }}
                    </span>

                    <a
                      v-if="isExternalHref(getItemHref(item))"
                      :href="getItemHref(item)"
                      class="inline-flex items-center gap-1.5 text-xs font-bold font-mono uppercase tracking-wider"
                      :class="isOrangeTheme ? 'text-orange-400 hover:text-orange-300' : 'text-emerald-400 hover:text-emerald-300'"
                    >
                      {{ isNews ? 'Leer Noticia Completa' : 'Ver Publicación' }} &rarr;
                    </a>
                    <NuxtLink
                      v-else
                      :to="getItemHref(item)"
                      class="inline-flex items-center gap-1.5 text-xs font-bold font-mono uppercase tracking-wider"
                      :class="isOrangeTheme ? 'text-orange-400 hover:text-orange-300' : 'text-emerald-400 hover:text-emerald-300'"
                    >
                      {{ isNews ? 'Leer Noticia Completa' : 'Ver Guía Completa' }} &rarr;
                    </NuxtLink>
                  </div>
                </div>
              </article>

              <!-- In-feed AdSense Slot tras la 2ª tarjeta -->
              <AdSlot
                v-if="index === 1"
                type="ad-in-feed"
                slot-id="1000000003"
              />
            </template>
          </div>

          <!-- PAGINACIÓN -->
          <nav
            v-if="paginationMeta.last_page > 1"
            class="flex items-center justify-center gap-2 pt-6"
            aria-label="Paginación de categoría"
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

        <!-- 4.2. COLUMNA DERECHA: SIDEBAR -->
        <aside class="lg:col-span-4 space-y-6">

          <!-- WIDGET NEWSLETTER INLINE CONECTADO A LA API V2 -->
          <div
            class="border rounded-2xl p-6 shadow-xl space-y-3"
            :class="isOrangeTheme
              ? 'bg-gradient-to-br from-orange-950/40 to-slate-900 border-orange-500/30'
              : 'bg-gradient-to-br from-emerald-950/40 to-slate-900 border-emerald-500/30'"
          >
            <div
              aria-hidden="true"
              class="w-8 h-8 rounded-lg flex items-center justify-center font-bold"
              :class="isOrangeTheme ? 'bg-orange-500/20 text-orange-400' : 'bg-emerald-500/20 text-emerald-400'"
            >
              ✉️
            </div>
            <h3 class="text-base font-bold text-white">
              {{ isNews ? 'Boletín de Actualidad Linux' : 'Boletín Técnico de La Guía Linux' }}
            </h3>
            <p class="text-xs text-slate-300 leading-relaxed">
              {{ isNews
                ? 'Recibe las últimas noticias de distribuciones, kernel y ciberseguridad directamente en tu correo. Doble opt-in, sin spam.'
                : 'Recibe nuevas guías, chuletas técnicas y trucos de terminal directamente en tu correo. Doble opt-in, sin spam.' }}
            </p>
            <form class="space-y-3" @submit.prevent="handleNewsletterSubmit">
              <label for="cat-newsletter-email" class="sr-only">Correo electrónico para el boletín</label>
              <input
                id="cat-newsletter-email"
                v-model="newsletterEmail"
                type="email"
                autocomplete="email"
                required
                placeholder="tu-correo@ejemplo.com"
                class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder-slate-400 focus:outline-none"
                :class="isOrangeTheme ? 'focus:border-orange-500' : 'focus:border-emerald-500'"
              />
              <label for="cat-newsletter-privacy" class="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer leading-snug">
                <input
                  id="cat-newsletter-privacy"
                  v-model="newsletterPrivacy"
                  type="checkbox"
                  required
                  class="mt-0.5 rounded border-slate-700 bg-slate-950"
                  :class="isOrangeTheme ? 'text-orange-500 focus:ring-orange-500' : 'text-emerald-500 focus:ring-emerald-500'"
                />
                <span>Acepto la <NuxtLink to="/privacidad" :class="isOrangeTheme ? 'text-orange-400' : 'text-emerald-400'" class="hover:underline">política de privacidad</NuxtLink>.</span>
              </label>
              <button
                type="submit"
                :disabled="newsletterStatus === 'submitting'"
                class="w-full py-2.5 font-bold rounded-xl text-xs transition-colors font-mono uppercase tracking-wider cursor-pointer disabled:opacity-60"
                :class="isOrangeTheme ? 'bg-orange-500 hover:bg-orange-400 text-slate-950' : 'bg-emerald-600 hover:bg-emerald-500 text-white'"
              >
                {{ newsletterStatus === 'submitting' ? 'Enviando...' : 'Suscribirme Gratis' }}
              </button>
              <p
                v-if="newsletterFeedback"
                role="status"
                class="text-[11px] font-mono"
                :class="newsletterStatus === 'success' ? 'text-emerald-400' : 'text-red-400'"
              >
                {{ newsletterFeedback }}
              </p>
            </form>
          </div>

          <!-- ANUNCIO ADSENSE SIDEBAR STICKY -->
          <AdSlot type="sidebar-rectangle" slot-id="1000000002" :sticky="true" />

          <!-- NUBE DE ETIQUETAS PONDERADA (SI HAY ETIQUETAS EN LA API) -->
          <div v-if="tags.length > 0" class="bg-slate-950 border border-slate-800 rounded-2xl p-6 space-y-4">
            <h3 class="text-sm font-bold text-slate-200 uppercase tracking-wider font-mono flex items-center gap-2">
              <span :class="isOrangeTheme ? 'text-orange-400' : 'text-emerald-400'">#</span> Nube de Etiquetas Populares
            </h3>
            <div class="flex flex-wrap items-center gap-2">
              <NuxtLink
                v-for="t in tags"
                :key="t.slug"
                :to="`/etiqueta/${t.slug}`"
                :class="[
                  getWeightedTagClasses(t.contents_count || 0),
                  isOrangeTheme
                    ? 'hover:border-orange-500 hover:text-orange-300'
                    : 'hover:border-emerald-500 hover:text-emerald-300'
                ]"
                class="px-2.5 py-1 rounded-lg font-mono transition-all hover:scale-105"
              >
                #{{ t.name }}<span v-if="showTagCloudCounts" class="opacity-75 text-[10px]"> ({{ t.contents_count || 0 }})</span>
              </NuxtLink>
            </div>
          </div>

        </aside>

      </div>

    </div>
  </div>
</template>
