<script setup lang="ts">
/**
 * pages/guia/[slug]/index.vue
 * Ficha Técnica y Lectura Directa / Índice de Pasos de Guía (MOD-10, 100% API V2)
 * La Guía Linux — Ecosistema laguialinux.com
 * Licencia: GNU AGPLv3
 * Autor: Raúl Caro Pastorino (https://raupulus.dev)
 */

import type { ContentDetailResource, ContentFileResource, ContentResource } from '~/types'
import {
  estimateReadingLabel,
  extractContentTags,
  extractPrimaryCategory,
  formatFileSize,
  GUIDES_CANONICAL_DOMAIN,
  isExternalHref,
  resolveContentHref,
  resolveContentKind,
} from '~/utils/contentRouting'
import { formatYear } from '~/utils/formatters'
import {
  getPreservedAsyncData,
  isUnmodifiedEmptyResponse,
  purgePreservedAsyncData,
  rememberPreservedAsyncData,
  resolveAsyncDataErrorFallback,
  waitForHydrationComplete,
} from '~/utils/asyncDataFallback'
import ContentRenderer from '~/components/ContentRenderer.vue'

const nuxtApp = useNuxtApp()
const route = useRoute()
const { platform, isNews } = usePlatform()
const api = useApiClient()

// 1. Identificación reactiva del Slug de la Guía
const guideSlug = computed(() => {
  try {
    return decodeURIComponent(String(route.params.slug || ''))
  } catch {
    return String(route.params.slug || '')
  }
})

// 2. Consulta 100% dinámica a API V2 (compatible con prerender y SPA fallback /200.html)
const fetchCompleted = ref(false)
const notFoundOnApi = ref(false)
let lastClientFetchAt = 0

const guideAsyncKey = computed(() => `guide-detail-${platform.value.slug}-${guideSlug.value}`)
const isValidGuideDetail = (
  candidate: ContentDetailResource | null | undefined
): candidate is ContentDetailResource =>
  Boolean(
    candidate &&
      typeof candidate === 'object' &&
      String(candidate.slug || '').toLowerCase() === guideSlug.value.toLowerCase()
  )

const {
  data: guideData,
  status,
  refresh: refreshGuide,
} = await useAsyncData<ContentDetailResource | null>(
  guideAsyncKey,
  async () => {
    const activeKey = guideAsyncKey.value
    const prevDetail = getPreservedAsyncData<ContentDetailResource>(
      nuxtApp,
      activeKey,
      isValidGuideDetail
    )
    if (import.meta.client) lastClientFetchAt = Date.now()
    try {
      const res = await api.getContentBySlug(guideSlug.value, {
        include: 'pages,taxonomies,seo,metadata,files,related',
        format: 'editorjs',
      })
      fetchCompleted.value = true
      if (res?.data) {
        const detail = res.data
        if (
          Array.isArray(detail.pages) &&
          detail.pages.length === 1 &&
          !detail.pages[0].body &&
          !detail.first_page?.body
        ) {
          const p = detail.pages[0]
          try {
            const pageIdentifier = p.slug || String(p.order ?? 1)
            const pageRes = await api.getContentPage(guideSlug.value, pageIdentifier, {
              format: 'editorjs',
            })
            if (pageRes?.data?.body) {
              detail.pages = [{ ...p, body: pageRes.data.body }]
            }
          } catch {
            const prevBody = prevDetail?.first_page?.body || prevDetail?.pages?.[0]?.body
            if (prevBody) {
              detail.pages = [{ ...p, body: prevBody }]
            }
          }
        }
        notFoundOnApi.value = false
        rememberPreservedAsyncData(nuxtApp, activeKey, detail, isValidGuideDetail)
        return detail
      }
      if (isUnmodifiedEmptyResponse(res) && prevDetail) {
        notFoundOnApi.value = false
        return prevDetail
      }
      purgePreservedAsyncData(nuxtApp, activeKey)
      notFoundOnApi.value = true
      return null
    } catch (err: any) {
      fetchCompleted.value = true
      const fallback = resolveAsyncDataErrorFallback<ContentDetailResource>(
        err,
        nuxtApp,
        activeKey,
        isValidGuideDetail
      )
      notFoundOnApi.value = fallback.notFound
      return fallback.data
    }
  },
  {
    watch: [guideSlug],
  }
)

if (guideData.value) {
  fetchCompleted.value = true
  rememberPreservedAsyncData(nuxtApp, guideAsyncKey.value, guideData.value, isValidGuideDetail)
}

if (import.meta.server && !guideData.value) {
  throw createError({
    statusCode: 404,
    statusMessage: `Guía "${guideSlug.value}" no encontrada en ${platform.value.name}`,
    fatal: true,
  })
}

const checkClientGuideExists = () => {
  if (!import.meta.client) return
  if (status.value === 'pending' || !fetchCompleted.value) return
  if (guideData.value) {
    const kind = resolveContentKind(guideData.value, 'laguialinux')
    if (kind === 'news' || kind === 'blog' || isNews.value) {
      const targetHref = resolveContentHref(guideData.value, platform.value.slug)
      if (targetHref !== route.path) {
        navigateTo(targetHref, {
          redirectCode: 301,
          external: isExternalHref(targetHref),
          replace: true,
        })
        return
      }
    }
  }
  if (!guideData.value && notFoundOnApi.value) {
    showError({
      statusCode: 404,
      statusMessage: `Guía "${guideSlug.value}" no encontrada en ${platform.value.name}`,
      fatal: false,
    })
  }
}

watch([guideSlug, fetchCompleted, () => status.value], () => {
  checkClientGuideExists()
})

const guide = computed(() => (isValidGuideDetail(guideData.value) ? guideData.value : null))
const primaryCategory = computed(() => extractPrimaryCategory(guide.value))
const guideTags = computed(() => extractContentTags(guide.value))

// 3. URLs y Navegación de Pasos
const guidePages = computed(() => guide.value?.pages || [])
const isMultiStepGuide = computed(() => guidePages.value.length > 1)

const firstStepSlug = computed(() => {
  if (guidePages.value.length > 0) {
    const first = guidePages.value[0]
    return first.slug || String(first.order ?? 1)
  }
  return 'principal'
})

const startGuideUrl = computed(() => `/guia/${guideSlug.value}/${firstStepSlug.value}`)

const singlePageBody = computed(() => {
  if (guide.value?.first_page?.body) return guide.value.first_page.body
  if (guidePages.value[0]?.body) return guidePages.value[0].body
  return ''
})

// 4. Badges Dinámicos, Metadatos Reales y Tokens de Color
const isOrangeTheme = computed(() => platform.value.themeAccent === 'orange' || isNews.value)

const difficultyColorClass = computed(() => {
  const diff = (guide.value?.metadata as any)?.difficulty || ''
  if (diff === 'Principiante') return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
  if (diff === 'Avanzado') return 'bg-red-500/20 text-red-400 border-red-500/30'
  return 'bg-amber-500/20 text-amber-400 border-amber-500/30'
})

// Extracción segura de ID de YouTube desde `metadata.youtube_video_id` o `metadata.youtube_video`
const youtubeVideoId = computed<string | null>(() => {
  const meta = guide.value?.metadata as any
  if (!meta) return null
  const raw = String(meta.youtube_video_id || meta.youtube_video || '').trim()
  if (!raw) return null
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw
  const match = raw.match(/(?:v=|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/)
  return match ? match[1] : null
})

// Archivos adjuntos reales desde `guide.files` (no imágenes)
const downloadableFiles = computed<ContentFileResource[]>(() => {
  const topFiles = Array.isArray(guide.value?.files) ? guide.value!.files : []
  return topFiles.filter((f) => !f.is_image && Boolean(f.url))
})

// Repositorio de código o web oficial desde `guide.metadata`
const repositoryUrl = computed<string | null>(() => {
  const meta = guide.value?.metadata as any
  if (!meta) return null
  return meta.gitlab || meta.github || meta.github_repo || null
})

const officialWebUrl = computed<string | null>(() => {
  const meta = guide.value?.metadata as any
  return meta?.web || null
})

// 5. Guías Relacionadas Reales desde `guide.related` o API V2
const relatedGuidesAsyncKey = `guide-related-${platform.value.slug}`
const isValidRelatedGuides = (items: unknown): items is ContentResource[] =>
  Array.isArray(items) && items.length > 0
const { data: fallbackRelatedData, refresh: refreshRelated } = await useAsyncData<
  ContentResource[]
>(relatedGuidesAsyncKey, async () => {
  const prevRelated = getPreservedAsyncData<ContentResource[]>(
    nuxtApp,
    relatedGuidesAsyncKey,
    isValidRelatedGuides
  )
  try {
    const res = await api.getContents({ type: 'guide', per_page: 5, sort: '-published_at' })
    if (Array.isArray(res?.data)) {
      rememberPreservedAsyncData(nuxtApp, relatedGuidesAsyncKey, res.data, isValidRelatedGuides)
      return res.data
    }
    if (isUnmodifiedEmptyResponse(res) && prevRelated) return prevRelated
    return []
  } catch (err) {
    const fallback = resolveAsyncDataErrorFallback<ContentResource[]>(
      err,
      nuxtApp,
      relatedGuidesAsyncKey,
      isValidRelatedGuides
    )
    return fallback.data ?? []
  }
})

if (isValidRelatedGuides(fallbackRelatedData.value)) {
  rememberPreservedAsyncData(nuxtApp, relatedGuidesAsyncKey, fallbackRelatedData.value)
}

const relatedGuides = computed<ContentResource[]>(() => {
  if (Array.isArray(guide.value?.related) && guide.value!.related.length > 0) {
    return guide.value!.related.filter((g) => g.slug !== guideSlug.value).slice(0, 3)
  }
  return (fallbackRelatedData.value || [])
    .filter((g) => g.slug !== guideSlug.value)
    .slice(0, 3)
})

const canonicalUrl = computed(() => `https://${GUIDES_CANONICAL_DOMAIN}/guia/${guideSlug.value}`)

let isComponentUnmounted = false

onMounted(async () => {
  await waitForHydrationComplete(nuxtApp)
  if (isComponentUnmounted) return
  if (Date.now() - lastClientFetchAt > 3000) {
    await refreshGuide()
    if (!isComponentUnmounted) {
      refreshRelated()
    }
  }
  if (!isComponentUnmounted) {
    checkClientGuideExists()
  }
})

onUnmounted(() => {
  isComponentUnmounted = true
})

// 6. SEO y Marcado Estructurado TechArticle con useSeoEngine
useSeoEngine(() => {
  const g = guide.value
  const seoBlock = g?.seo
  const cat = primaryCategory.value
  const meta = (g?.metadata || {}) as any
  const testedDistros = Array.isArray(meta.distros_tested)
    ? meta.distros_tested
    : Array.isArray(meta.testedDistros)
      ? meta.testedDistros
      : []

  return {
    title: seoBlock?.title || g?.seo_title || g?.title || 'Guía Técnica',
    ogTitle: seoBlock?.og_title || seoBlock?.title || g?.seo_title || g?.title,
    description:
      seoBlock?.description ||
      g?.seo_description ||
      g?.excerpt ||
      'Tutorial técnico en La Guía Linux',
    keywords:
      seoBlock?.keywords ||
      (guideTags.value.length > 0 ? guideTags.value.map((t) => t.name) : null),
    robotsDirective: seoBlock?.robots || undefined,
    canonicalUrl: seoBlock?.canonical_url || canonicalUrl.value,
    imageUrl:
      seoBlock?.image ||
      g?.image?.url ||
      `https://${GUIDES_CANONICAL_DOMAIN}/assets/img/covers/cover_guias.webp`,
    imageAlt: seoBlock?.image_alt || g?.image?.alt || g?.title,
    type: 'article',
    publishedAt: g?.published_at,
    modifiedAt: g?.updated_at || g?.published_at,
    schemaType: 'TechArticle',
    breadcrumbs: [
      { name: 'Inicio', url: `https://${GUIDES_CANONICAL_DOMAIN}/` },
      { name: 'Guías', url: `https://${GUIDES_CANONICAL_DOMAIN}/guias` },
      ...(cat
        ? [{ name: cat.name, url: `https://${GUIDES_CANONICAL_DOMAIN}/categoria/${cat.slug}` }]
        : []),
      { name: g?.title || 'Guía', url: canonicalUrl.value },
    ],
    techMeta: {
      difficulty: meta.difficulty || undefined,
      prerequisites: Array.isArray(meta.prerequisites) ? meta.prerequisites : [],
      testedDistros,
      readingTimeMinutes: Number(meta.reading_time_minutes) || undefined,
    },
  }
})
</script>

<template>
  <div class="min-h-screen flex flex-col">

    <!-- SKELETON DE CARGA EN CLIENTE (SPA FALLBACK) -->
    <div v-if="!guide && status === 'pending'" class="max-w-5xl mx-auto w-full px-4 py-12 space-y-6 animate-pulse">
      <div class="h-4 w-52 bg-slate-800 rounded"></div>
      <div class="h-56 w-full bg-slate-900 border border-slate-800 rounded-3xl"></div>
      <div class="h-72 w-full bg-slate-900 border border-slate-800 rounded-3xl"></div>
    </div>

    <!-- ERROR DE CONEXIÓN -->
    <div v-else-if="!guide && !notFoundOnApi" class="max-w-2xl mx-auto px-4 py-20 text-center space-y-4">
      <h1 class="font-heading text-2xl font-bold text-white">No se pudo cargar la guía</h1>
      <p class="text-sm text-slate-400">Verifica tu conexión con la API e inténtalo nuevamente.</p>
      <button
        type="button"
        @click="refreshGuide()"
        class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-bold cursor-pointer"
      >
        Reintentar carga
      </button>
    </div>

    <template v-else-if="guide">
      <!-- 1. BREADCRUMBS -->
      <nav class="max-w-5xl mx-auto w-full px-4 pt-6 text-xs text-slate-300 font-mono flex items-center gap-2 flex-wrap" aria-label="Ruta de navegación">
        <NuxtLink to="/" class="text-slate-400 hover:text-emerald-400 transition-colors">Inicio</NuxtLink>
        <span aria-hidden="true" class="text-slate-500">/</span>
        <NuxtLink to="/guias" class="text-slate-400 hover:text-emerald-400 transition-colors">Guías</NuxtLink>
        <template v-if="primaryCategory">
          <span aria-hidden="true" class="text-slate-500">/</span>
          <NuxtLink
            :to="`/categoria/${primaryCategory.slug}`"
            class="text-slate-400 hover:text-emerald-400 transition-colors"
          >
            {{ primaryCategory.name }}
          </NuxtLink>
        </template>
        <span aria-hidden="true" class="text-slate-500">/</span>
        <span class="text-slate-200 font-semibold truncate">{{ guide.title }}</span>
      </nav>

      <!-- 2. CONTENIDO PRINCIPAL: RESUMEN Y FICHA -->
      <div class="max-w-5xl mx-auto w-full px-4 py-6 flex-1 space-y-8">

        <!-- CABECERA HÉROE TÉCNICA CON EFECTO BLUR -->
        <header class="bg-slate-950 border border-slate-800 rounded-3xl p-6 sm:p-10 relative overflow-hidden shadow-2xl">
          <div
            v-if="guide.image?.url"
            class="absolute inset-0 bg-cover bg-center opacity-10 filter blur-2xl scale-125 pointer-events-none"
            :style="{ backgroundImage: `url(${guide.image.url})` }"
          ></div>

          <div class="relative z-10 space-y-4">
            <div class="flex flex-wrap items-center gap-2.5 text-xs font-mono">
              <NuxtLink
                v-if="primaryCategory"
                :to="`/categoria/${primaryCategory.slug}`"
                class="px-3 py-1 rounded-full font-bold border transition-colors"
                :class="isOrangeTheme
                  ? 'bg-orange-500/20 text-orange-400 border-orange-500/30 hover:bg-orange-500/30'
                  : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/30'"
              >
                {{ primaryCategory.name }}
              </NuxtLink>
              <span
                v-else
                class="px-3 py-1 rounded-full font-bold border"
                :class="isOrangeTheme
                  ? 'bg-orange-500/20 text-orange-400 border-orange-500/30'
                  : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'"
              >
                {{ guide.type?.name || 'Guía Técnica' }}
              </span>

              <span
                v-if="(guide.metadata as any)?.difficulty"
                class="px-3 py-1 rounded-full font-bold border"
                :class="difficultyColorClass"
              >
                {{ (guide.metadata as any).difficulty }}
              </span>

              <span class="text-slate-500">•</span>
              <span class="text-slate-300 flex items-center gap-1">
                <Icon name="lucide:clock" class="w-3.5 h-3.5" />
                {{ estimateReadingLabel(guide) }}
              </span>

              <span class="text-slate-500">•</span>
              <span class="text-slate-300 flex items-center gap-1">
                <Icon name="lucide:layers" class="w-3.5 h-3.5" />
                {{ guidePages.length || 1 }} {{ (guidePages.length || 1) === 1 ? 'Sección' : 'Pasos' }}
              </span>

              <template v-if="guide.updated_at || guide.published_at">
                <span class="text-slate-500">•</span>
                <span class="text-slate-400">
                  📅 Actualizado: {{ formatYear(guide.updated_at || guide.published_at) }}
                </span>
              </template>
            </div>

            <!-- Distribuciones Testeadas (solo si existen en API) -->
            <div
              v-if="(guide.metadata as any)?.distros_tested?.length"
              class="flex flex-wrap items-center gap-2 pt-1"
            >
              <span class="text-xs font-mono text-slate-400">Testado en:</span>
              <span
                v-for="distro in (guide.metadata as any).distros_tested"
                :key="distro"
                class="px-2.5 py-0.5 rounded-lg bg-slate-900 border border-slate-700/80 text-[11px] font-mono text-slate-300 font-semibold"
              >
                🐧 {{ distro }}
              </span>
            </div>

            <!-- Título H1 -->
            <h1 class="text-3xl sm:text-4xl md:text-5xl font-black text-white tracking-tight leading-tight pt-1 font-heading">
              {{ guide.title }}
            </h1>

            <!-- Extracto Técnico -->
            <p v-if="guide.excerpt" class="text-slate-300 text-base sm:text-lg leading-relaxed max-w-3xl">
              {{ guide.excerpt }}
            </p>

            <!-- Etiquetas Reales -->
            <div v-if="guideTags.length > 0" class="flex flex-wrap items-center gap-2 pt-1">
              <NuxtLink
                v-for="tag in guideTags"
                :key="tag.slug"
                :to="`/etiqueta/${tag.slug}`"
                class="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-xs font-mono text-slate-300 hover:text-emerald-300 transition-colors"
              >
                #{{ tag.name }}
              </NuxtLink>
            </div>

            <!-- Autor Oficial Raúl Caro Pastorino -->
            <div class="flex items-center gap-3 pt-2 text-xs text-slate-400">
              <div aria-hidden="true" class="w-7 h-7 rounded-full bg-slate-800 flex items-center justify-center font-bold text-white border border-slate-700">
                R
              </div>
              <div>
                Por
                <a
                  href="https://raupulus.dev"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-white font-semibold hover:underline"
                >
                  Raúl Caro Pastorino (@raupulus)
                </a>
                · Contacto: <code class="text-slate-300">public@laguialinux.com</code>
              </div>
            </div>

            <!-- Botones de Acción Primaria -->
            <div v-if="isMultiStepGuide" class="flex flex-wrap items-center gap-4 pt-4">
              <NuxtLink
                :to="startGuideUrl"
                class="inline-flex items-center gap-2 px-6 py-3.5 font-bold rounded-xl text-sm font-mono tracking-wider transition-all transform hover:-translate-y-0.5 shadow-lg cursor-pointer"
                :class="isOrangeTheme
                  ? 'bg-orange-500 hover:bg-orange-400 text-slate-950 shadow-orange-500/25'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/25'"
              >
                <span>Comenzar Guía (Paso 1)</span>
                <Icon name="lucide:arrow-right" class="w-4 h-4" />
              </NuxtLink>

              <a
                href="#indice"
                class="px-5 py-3.5 bg-slate-900 hover:bg-slate-800 text-slate-300 rounded-xl text-sm font-semibold border border-slate-700 transition-colors"
              >
                Ver Índice de Pasos ↓
              </a>
            </div>
          </div>
        </header>

        <!-- 3. CAJA DE REQUISITOS PREVIOS Y ADVERTENCIAS -->
        <section
          v-if="(guide.metadata as any)?.prerequisites?.length"
          class="bg-slate-950 border-l-4 border-amber-500 border border-slate-800 rounded-2xl p-6 shadow-sm"
        >
          <div class="flex items-center gap-2.5 mb-3">
            <Icon name="lucide:shield-alert" class="w-5 h-5 text-amber-400" />
            <h2 class="text-base font-bold text-white font-heading">
              Requisitos Previos y Advertencias
            </h2>
          </div>
          <ul class="space-y-2 text-xs sm:text-sm text-slate-300 list-disc list-inside">
            <li v-for="(req, i) in (guide.metadata as any).prerequisites" :key="i">
              {{ req }}
            </li>
          </ul>
        </section>

        <!-- 4. REPRODUCTOR YOUTUBE LITE FACADE (SOLO SI HAY VÍDEO REAL EN METADATA) -->
        <section
          v-if="youtubeVideoId"
          class="bg-slate-950 border border-slate-800 rounded-2xl p-6 shadow-md"
        >
          <div class="flex items-center justify-between mb-4">
            <h2 class="text-base font-bold text-white flex items-center gap-2 font-mono">
              <span class="text-red-500" aria-hidden="true">▶</span> Vídeo Complementario Explicativo
            </h2>
            <span class="text-xs text-slate-400 font-mono">YouTube</span>
          </div>

          <YouTubeLite :video-id="youtubeVideoId" :title="guide.title" />
        </section>

        <!-- 5. FICHEROS DESCARGABLES Y RECURSOS EXTERNOS REALES -->
        <section
          v-if="downloadableFiles.length > 0 || repositoryUrl || officialWebUrl"
          class="grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          <div
            v-for="file in downloadableFiles"
            :key="file.id"
            class="bg-slate-950 border border-slate-800 rounded-2xl p-5 flex items-start justify-between"
          >
            <div>
              <span class="text-xs font-mono uppercase font-bold text-emerald-400">
                Recurso Descargable
              </span>
              <h3 class="text-sm font-bold text-white mt-1">{{ file.title || file.original_name }}</h3>
              <p v-if="file.description" class="text-xs text-slate-400 mt-1">{{ file.description }}</p>
            </div>
            <a
              :href="file.url"
              target="_blank"
              rel="noopener noreferrer"
              download
              class="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-mono text-slate-200 transition-colors whitespace-nowrap ml-3"
            >
              Descargar<template v-if="formatFileSize(file.size)"> ({{ formatFileSize(file.size) }})</template> ↓
            </a>
          </div>

          <div
            v-if="repositoryUrl"
            class="bg-slate-950 border border-slate-800 rounded-2xl p-5 flex items-start justify-between"
          >
            <div>
              <span class="text-xs font-mono text-cyan-400 uppercase font-bold">
                Repositorio de Código
              </span>
              <h3 class="text-sm font-bold text-white mt-1">GitLab / GitHub</h3>
              <p class="text-xs text-slate-400 mt-1">Scripts, configuraciones e historial de cambios.</p>
            </div>
            <a
              :href="repositoryUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-mono text-slate-200 transition-colors whitespace-nowrap ml-3"
            >
              Ver Código ↗
            </a>
          </div>

          <div
            v-if="officialWebUrl"
            class="bg-slate-950 border border-slate-800 rounded-2xl p-5 flex items-start justify-between"
          >
            <div>
              <span class="text-xs font-mono text-emerald-400 uppercase font-bold">
                Enlace de Referencia
              </span>
              <h3 class="text-sm font-bold text-white mt-1">Documentación / Sitio Oficial</h3>
              <p class="text-xs text-slate-400 mt-1 truncate max-w-xs">{{ officialWebUrl }}</p>
            </div>
            <a
              :href="officialWebUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-mono text-slate-200 transition-colors whitespace-nowrap ml-3"
            >
              Abrir ↗
            </a>
          </div>
        </section>

        <!-- 6A. CONTENIDO COMPLETO DIRECTO PARA GUÍAS DE 1 SOLA PÁGINA (SEO + UX ÓPTIMO) -->
        <article
          v-if="!isMultiStepGuide && singlePageBody"
          class="bg-slate-950 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-xl"
        >
          <ContentRenderer :content="singlePageBody" />
        </article>

        <!-- 6B. ÍNDICE INTERACTIVO DE PASOS PARA GUÍAS MULTIPASO -->
        <section
          v-if="isMultiStepGuide"
          id="indice"
          class="bg-slate-950 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl"
        >
          <div class="flex items-center justify-between mb-6 pb-4 border-b border-slate-800">
            <div>
              <h2 class="text-xl font-bold text-white tracking-tight flex items-center gap-2 font-heading">
                <span aria-hidden="true">📑</span> Índice y Secciones de la Guía
              </h2>
              <p class="text-xs text-slate-400 mt-1">
                Sigue el orden recomendado para asegurar la correcta ejecución del procedimiento.
              </p>
            </div>
            <span
              class="text-xs font-mono px-2.5 py-1 rounded border"
              :class="isOrangeTheme
                ? 'text-orange-400 bg-orange-500/10 border-orange-500/20'
                : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'"
            >
              {{ guidePages.length }} Pasos
            </span>
          </div>

          <div class="space-y-4">
            <NuxtLink
              v-for="(page, idx) in guidePages"
              :key="page.id"
              :to="`/guia/${guideSlug}/${page.slug || String(page.order ?? idx + 1)}`"
              class="flex items-start gap-4 p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-500 transition-all group"
            >
              <div
                class="w-8 h-8 rounded-lg font-bold font-mono text-sm flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform"
                :class="idx === 0
                  ? (isOrangeTheme ? 'bg-orange-600 text-slate-950' : 'bg-emerald-600 text-slate-950')
                  : 'bg-slate-800 text-slate-300'"
              >
                {{ String(idx + 1).padStart(2, '0') }}
              </div>
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between gap-2">
                  <h3 class="text-base font-bold text-white group-hover:text-emerald-400 transition-colors">
                    {{ page.title }}
                  </h3>
                </div>
                <p class="text-xs text-slate-400 mt-1">
                  Fase {{ idx + 1 }}: Haz clic para acceder a las instrucciones y comandos detallados.
                </p>
              </div>
              <span aria-hidden="true" class="text-slate-500 group-hover:text-emerald-400 transition-colors text-lg">→</span>
            </NuxtLink>
          </div>

          <div class="mt-8 pt-6 border-t border-slate-800 flex justify-end">
            <NuxtLink
              :to="startGuideUrl"
              class="inline-flex items-center gap-2 px-6 py-3 font-bold rounded-xl text-xs font-mono uppercase tracking-wider transition-all cursor-pointer"
              :class="isOrangeTheme
                ? 'bg-orange-600 hover:bg-orange-500 text-white'
                : 'bg-emerald-600 hover:bg-emerald-500 text-slate-950'"
            >
              <span>Comenzar Paso 1: {{ guidePages[0]?.title || 'Inicio' }}</span>
              <Icon name="lucide:arrow-right" class="w-4 h-4" />
            </NuxtLink>
          </div>
        </section>

        <!-- 7. ANUNCIO ADSENSE IN-ARTICLE ANTI-CLS -->
        <AdSlot type="in-article-banner" slot-id="1000000004" />

        <!-- 8. GUÍAS RELACIONADAS -->
        <section v-if="relatedGuides.length > 0" class="pt-6">
          <h2 class="text-lg font-bold text-white font-heading mb-4 flex items-center gap-2">
            <span aria-hidden="true">📚</span> Guías y Tutoriales Relacionados
          </h2>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <template v-for="rel in relatedGuides" :key="rel.id || rel.slug">
              <a
                v-if="isExternalHref(resolveContentHref(rel, platform.slug))"
                :href="resolveContentHref(rel, platform.slug)"
                class="bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-2xl p-4 transition-all group flex flex-col justify-between"
              >
                <div>
                  <span class="text-[10px] font-mono uppercase font-bold text-slate-400">
                    {{ extractPrimaryCategory(rel)?.name || 'Contenido Relacionado' }}
                  </span>
                  <h3 class="text-sm font-bold text-white group-hover:text-emerald-400 transition-colors mt-1 line-clamp-2">
                    {{ rel.title }}
                  </h3>
                  <p class="text-xs text-slate-400 mt-2 line-clamp-2">{{ rel.excerpt }}</p>
                </div>
                <div class="pt-3 mt-3 border-t border-slate-900 flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>Abrir contenido</span>
                  <span aria-hidden="true" class="group-hover:translate-x-1 transition-transform">↗</span>
                </div>
              </a>
              <NuxtLink
                v-else
                :to="resolveContentHref(rel, platform.slug)"
                class="bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-2xl p-4 transition-all group flex flex-col justify-between"
              >
                <div>
                  <span class="text-[10px] font-mono uppercase font-bold text-slate-400">
                    {{ extractPrimaryCategory(rel)?.name || 'Guía Relacionada' }}
                  </span>
                  <h3 class="text-sm font-bold text-white group-hover:text-emerald-400 transition-colors mt-1 line-clamp-2">
                    {{ rel.title }}
                  </h3>
                  <p class="text-xs text-slate-400 mt-2 line-clamp-2">{{ rel.excerpt }}</p>
                </div>
                <div class="pt-3 mt-3 border-t border-slate-900 flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>Leer guía</span>
                  <span aria-hidden="true" class="group-hover:translate-x-1 transition-transform">→</span>
                </div>
              </NuxtLink>
            </template>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
