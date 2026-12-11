<script setup lang="ts">
/**
 * pages/noticia/[slug].vue
 * Lector Continuo de Noticias sin Paginación (MOD-14, 100% API V2)
 * La Guía Linux News — news.laguialinux.com
 * Licencia: GNU AGPLv3
 * Autor: Raúl Caro Pastorino (https://raupulus.dev)
 */

import type { ContentDetailResource, ContentFileResource, ContentPageResource, ContentResource } from '~/types'
import {
  estimateReadingLabel,
  extractContentTags,
  extractPrimaryCategory,
  formatFileSize,
  GUIDES_CANONICAL_DOMAIN,
  isExternalHref,
  NEWS_CANONICAL_DOMAIN,
  resolveContentHref,
  resolveContentKind,
} from '~/utils/contentRouting'
import { extractYouTubeVideoId } from '~/utils/contentParser'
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

// 1. Identificación reactiva del Slug de la Noticia
const newsSlug = computed(() => {
  try {
    return decodeURIComponent(String(route.params.slug || ''))
  } catch {
    return String(route.params.slug || '')
  }
})

// 2. Consulta 100% dinámica a API V2 (con hidratación de páginas completas y soporte SPA fallback /200.html)
const fetchCompleted = ref(false)
const notFoundOnApi = ref(false)
let lastClientFetchAt = 0

const newsAsyncKey = computed(() => `news-detail-${platform.value.slug}-${newsSlug.value}`)
const isValidNewsDetail = (
  candidate: ContentDetailResource | null | undefined
): candidate is ContentDetailResource =>
  Boolean(
    candidate &&
      typeof candidate === 'object' &&
      String(candidate.slug || '').toLowerCase() === newsSlug.value.toLowerCase()
  )

const {
  data: newsData,
  status,
  refresh: refreshNews,
} = await useAsyncData<ContentDetailResource | null>(
  newsAsyncKey,
  async () => {
    const activeKey = newsAsyncKey.value
    const prevDetail = getPreservedAsyncData<ContentDetailResource>(
      nuxtApp,
      activeKey,
      isValidNewsDetail
    )
    if (import.meta.client) lastClientFetchAt = Date.now()
    try {
      const res = await api.getContentBySlug(newsSlug.value, {
        include: 'pages,taxonomies,seo,metadata,files,galleries,related',
        format: 'editorjs',
      })

      if (!res?.data) {
        if (isUnmodifiedEmptyResponse(res) && prevDetail) {
          notFoundOnApi.value = false
          fetchCompleted.value = true
          return prevDetail
        }
        purgePreservedAsyncData(nuxtApp, activeKey)
        notFoundOnApi.value = true
        fetchCompleted.value = true
        return null
      }

      const detail = res.data
      // Si la noticia tiene múltiples páginas y alguna viene sin `body`, hidratarlas en paralelo
      if (Array.isArray(detail.pages) && detail.pages.length > 0) {
        const hydratedPages = await Promise.all(
          detail.pages.map(async (p, idx): Promise<ContentPageResource> => {
            if (p.body) return p
            if (idx === 0 && detail.first_page?.body) {
              return { ...p, body: detail.first_page.body }
            }
            try {
              const pageIdentifier = p.slug || String(p.order ?? idx + 1)
              const pageRes = await api.getContentPage(newsSlug.value, pageIdentifier, {
                format: 'editorjs',
              })
              if (pageRes?.data?.body) {
                return { ...p, body: pageRes.data.body }
              }
            } catch {
              const prevPage = prevDetail?.pages?.find(
                (pp) => pp.id === p.id || (p.slug && pp.slug === p.slug) || pp.order === p.order
              )
              if (prevPage?.body) {
                return { ...p, body: prevPage.body }
              }
            }
            return p
          })
        )
        detail.pages = hydratedPages
      }

      notFoundOnApi.value = false
      fetchCompleted.value = true
      rememberPreservedAsyncData(nuxtApp, activeKey, detail, isValidNewsDetail)
      return detail
    } catch (err: any) {
      fetchCompleted.value = true
      const fallback = resolveAsyncDataErrorFallback<ContentDetailResource>(
        err,
        nuxtApp,
        activeKey,
        isValidNewsDetail
      )
      notFoundOnApi.value = fallback.notFound
      return fallback.data
    }
  },
  { watch: [newsSlug] }
)

if (newsData.value) {
  fetchCompleted.value = true
  rememberPreservedAsyncData(nuxtApp, newsAsyncKey.value, newsData.value, isValidNewsDetail)
}

if (import.meta.server && !newsData.value) {
  throw createError({
    statusCode: 404,
    statusMessage: `Noticia "${newsSlug.value}" no encontrada`,
    fatal: true,
  })
}

const checkClientNewsExists = () => {
  if (!import.meta.client) return
  if (status.value === 'pending' || !fetchCompleted.value) return
  if (newsData.value) {
    const kind = resolveContentKind(newsData.value, 'news')
    if (kind !== 'news' || !isNews.value) {
      const targetHref = resolveContentHref(newsData.value, platform.value.slug)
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
  if (!newsData.value && notFoundOnApi.value) {
    showError({
      statusCode: 404,
      statusMessage: `Noticia "${newsSlug.value}" no encontrada`,
      fatal: false,
    })
  }
}

watch([newsSlug, fetchCompleted, () => status.value], () => {
  checkClientNewsExists()
})

const news = computed(() => (isValidNewsDetail(newsData.value) ? newsData.value : null))
const primaryCategory = computed(() => extractPrimaryCategory(news.value))
const newsTags = computed(() => extractContentTags(news.value))

const youtubeVideoId = computed<string>(() => {
  const meta = (news.value?.metadata || {}) as any
  return extractYouTubeVideoId(meta.youtube_video_id || meta.youtube_video)
})

const downloadableFiles = computed<ContentFileResource[]>(() => {
  const topFiles = Array.isArray(news.value?.files) ? news.value!.files : []
  return topFiles.filter((f) => !f.is_image && Boolean(f.url))
})

// 3. Flujo Continuo: Todas las secciones en secuencia vertical continua
const sections = computed<ContentPageResource[]>(() => {
  const n = news.value
  if (!n) return []
  if (Array.isArray(n.pages) && n.pages.length > 0) {
    const withBodies = n.pages.filter((p) => Boolean(p.body))
    if (withBodies.length > 0) return withBodies
  }
  if (n.first_page) return [n.first_page]
  return n.pages || []
})

// 4. Barra de Progreso de Scroll Horizontal en la parte superior
const scrollProgress = ref(0)
const calculateScroll = () => {
  if (import.meta.client) {
    const totalHeight = document.documentElement.scrollHeight - window.innerHeight
    if (totalHeight > 0) {
      scrollProgress.value = Math.min(100, Math.max(0, (window.scrollY / totalHeight) * 100))
    } else {
      scrollProgress.value = 0
    }
  }
}
const onScroll = calculateScroll

// 5. Formateo de Fecha en Castellano
const formattedDate = computed(() => {
  if (!news.value?.published_at) return 'Fecha no disponible'
  try {
    const d = new Date(news.value.published_at)
    return (
      d.toLocaleDateString('es-ES', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Madrid',
      }) + ' CET'
    )
  } catch {
    return news.value.published_at
  }
})

// 6. Fuentes Primarias de la Noticia (desde `metadata.sources` o `metadata.web`)
const sourcesList = computed<Array<{ title: string; url: string }>>(() => {
  const meta = (news.value?.metadata || {}) as any
  if (Array.isArray(meta.sources) && meta.sources.length > 0) {
    return meta.sources.filter((s: any) => s?.url)
  }
  if (meta.web) {
    return [{ title: meta.web, url: meta.web }]
  }
  return []
})

// 7. Noticias Relacionadas 100% desde API V2
const relatedNewsAsyncKey = `news-related-${platform.value.slug}`
const isValidRelatedNews = (items: unknown): items is ContentResource[] =>
  Array.isArray(items) && items.length > 0
const { data: fallbackRelatedData, refresh: refreshRelated } = await useAsyncData<
  ContentResource[]
>(relatedNewsAsyncKey, async () => {
  const prevRelated = getPreservedAsyncData<ContentResource[]>(
    nuxtApp,
    relatedNewsAsyncKey,
    isValidRelatedNews
  )
  try {
    const res = await api.getContents({ type: 'news', per_page: 5, sort: '-published_at' })
    if (Array.isArray(res?.data)) {
      rememberPreservedAsyncData(nuxtApp, relatedNewsAsyncKey, res.data, isValidRelatedNews)
      return res.data
    }
    if (isUnmodifiedEmptyResponse(res) && prevRelated) return prevRelated
    return []
  } catch (err) {
    const fallback = resolveAsyncDataErrorFallback<ContentResource[]>(
      err,
      nuxtApp,
      relatedNewsAsyncKey,
      isValidRelatedNews
    )
    return fallback.data ?? []
  }
})

if (isValidRelatedNews(fallbackRelatedData.value)) {
  rememberPreservedAsyncData(nuxtApp, relatedNewsAsyncKey, fallbackRelatedData.value)
}

const relatedNews = computed(() => {
  const apiRelated = news.value?.related
  const sourceList =
    Array.isArray(apiRelated) && apiRelated.length > 0
      ? apiRelated
      : fallbackRelatedData.value || []

  return sourceList
    .filter((n: any) => n?.slug && n.slug !== newsSlug.value)
    .slice(0, 3)
    .map((n: any) => {
      const href = resolveContentHref(n, platform.value.slug)
      return {
        id: n.id || n.slug,
        slug: n.slug,
        href,
        external: isExternalHref(href),
        title: n.title,
        excerpt: n.excerpt || n.seo_description || '',
        categoryName: extractPrimaryCategory(n)?.name || n.type?.name || 'Actualidad',
      }
    })
})

// 8. Enlace canónico SIEMPRE en el dominio oficial de noticias (evita duplicidad entre dominios)
const canonicalUrl = computed(() => `https://${NEWS_CANONICAL_DOMAIN}/noticia/${newsSlug.value}`)
const copyShareFeedback = ref(false)

const copyShareLink = () => {
  if (import.meta.client && navigator.clipboard) {
    navigator.clipboard.writeText(canonicalUrl.value)
    copyShareFeedback.value = true
    setTimeout(() => {
      copyShareFeedback.value = false
    }, 2500)
  }
}

let isComponentUnmounted = false

onMounted(async () => {
  if (import.meta.client) {
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', calculateScroll, { passive: true })
    calculateScroll()
  }
  await waitForHydrationComplete(nuxtApp)
  if (isComponentUnmounted) return
  if (Date.now() - lastClientFetchAt > 3000) {
    await refreshNews()
    if (!isComponentUnmounted) {
      refreshRelated()
    }
  }
  if (!isComponentUnmounted) {
    checkClientNewsExists()
  }
})

onUnmounted(() => {
  isComponentUnmounted = true
  if (import.meta.client) {
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('resize', calculateScroll)
  }
})

// 9. SEO y Marcado Estructurado NewsArticle con useSeoEngine consumiendo `seo.*` de API V2
useSeoEngine(() => {
  const n = news.value
  const seoBlock = n?.seo
  const cat = primaryCategory.value

  return {
    title: seoBlock?.title || n?.seo_title || n?.title || 'Noticia de Actualidad',
    ogTitle: seoBlock?.og_title || seoBlock?.title || n?.seo_title || n?.title,
    description:
      seoBlock?.description ||
      n?.seo_description ||
      n?.excerpt ||
      'Noticia sobre software libre y GNU/Linux',
    keywords:
      seoBlock?.keywords ||
      (newsTags.value.length > 0 ? newsTags.value.map((t) => t.name) : null),
    robotsDirective: seoBlock?.robots || undefined,
    canonicalUrl: seoBlock?.canonical_url || canonicalUrl.value,
    imageUrl:
      seoBlock?.image ||
      n?.image?.url ||
      `https://${NEWS_CANONICAL_DOMAIN}/assets/img/covers/hero_news.webp`,
    imageAlt: seoBlock?.image_alt || n?.image?.alt || n?.title,
    type: 'article',
    publishedAt: n?.published_at,
    modifiedAt: n?.updated_at || n?.published_at,
    schemaType: 'NewsArticle',
    breadcrumbs: [
      { name: 'Inicio', url: `https://${NEWS_CANONICAL_DOMAIN}/` },
      ...(cat
        ? [{ name: cat.name, url: `https://${NEWS_CANONICAL_DOMAIN}/categoria/${cat.slug}` }]
        : []),
      { name: n?.title || 'Noticia', url: canonicalUrl.value },
    ],
  }
})
</script>

<template>
  <div class="min-h-screen flex flex-col font-sans selection:bg-orange-500 selection:text-white">

    <!-- SKELETON DE CARGA EN CLIENTE (SPA FALLBACK) -->
    <div v-if="!news && status === 'pending'" class="max-w-4xl mx-auto w-full px-4 py-14 space-y-6 animate-pulse">
      <div class="h-4 w-48 bg-slate-800 rounded"></div>
      <div class="h-12 w-4/5 bg-slate-800 rounded"></div>
      <div class="aspect-video w-full bg-slate-900 border border-slate-800 rounded-2xl"></div>
      <div class="h-48 w-full bg-slate-900 border border-slate-800 rounded-2xl"></div>
    </div>

    <!-- ERROR DE CONEXIÓN -->
    <div v-else-if="!news && !notFoundOnApi" class="max-w-2xl mx-auto px-4 py-20 text-center space-y-4">
      <h1 class="font-heading text-2xl font-bold text-white">No se pudo cargar la noticia</h1>
      <p class="text-sm text-slate-400">Verifica tu conexión con la API e inténtalo nuevamente.</p>
      <button
        type="button"
        @click="refreshNews()"
        class="px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-mono text-xs font-bold cursor-pointer"
      >
        Reintentar carga
      </button>
    </div>

    <template v-else-if="news">
      <!-- BARRA FIJA DE PROGRESO DE LECTURA -->
      <div
        aria-hidden="true"
        class="fixed top-0 left-0 h-1 bg-gradient-to-r from-orange-600 to-amber-500 z-50 transition-all duration-75"
        :style="{ width: `${scrollProgress}%` }"
      ></div>

      <!-- 1. BREADCRUMBS -->
      <nav class="max-w-5xl mx-auto w-full px-4 pt-6 text-xs text-slate-300 font-mono flex items-center gap-2 flex-wrap" aria-label="Ruta de navegación">
        <NuxtLink v-if="isNews" to="/" class="text-slate-400 hover:text-orange-400 transition-colors">Inicio</NuxtLink>
        <a v-else :href="`https://${NEWS_CANONICAL_DOMAIN}/`" class="text-slate-400 hover:text-orange-400 transition-colors">Noticias</a>
        <template v-if="primaryCategory">
          <span aria-hidden="true" class="text-slate-500">/</span>
          <NuxtLink
            v-if="isNews"
            :to="`/categoria/${primaryCategory.slug}`"
            class="text-slate-400 hover:text-orange-400 transition-colors"
          >
            {{ primaryCategory.name }}
          </NuxtLink>
          <a
            v-else
            :href="`https://${NEWS_CANONICAL_DOMAIN}/categoria/${primaryCategory.slug}`"
            class="text-slate-400 hover:text-orange-400 transition-colors"
          >
            {{ primaryCategory.name }}
          </a>
        </template>
        <span aria-hidden="true" class="text-slate-500">/</span>
        <span class="text-slate-200 font-semibold truncate">{{ news.title }}</span>
      </nav>

      <!-- WIDGET KERNEL WATCHER & CVE ALERT BANNER CONDICIONALES -->
      <div class="max-w-5xl mx-auto w-full px-4 space-y-2 mt-4">
        <CveAlertBanner v-if="platform.features.cveAlerts || isNews" />
        <KernelWatcherWidget v-if="platform.features.kernelWatcher || isNews" />
      </div>

      <!-- BANNER PUBLICITARIO TOP LEADERBOARD -->
      <div class="max-w-5xl mx-auto w-full px-4 mt-4">
        <AdSlot type="header-leaderboard" slot-id="1000000001" />
      </div>

      <!-- CONTENIDO PRINCIPAL: LECTURA CONTINUA -->
      <div class="max-w-4xl mx-auto w-full px-4 py-8 flex-1 space-y-8">

        <!-- CABECERA PERIODÍSTICA -->
        <header class="space-y-4">
          <div class="flex flex-wrap items-center gap-3 text-xs">
            <NuxtLink
              v-if="primaryCategory && isNews"
              :to="`/categoria/${primaryCategory.slug}`"
              class="px-2.5 py-1 rounded font-bold uppercase tracking-wider border bg-orange-500/10 text-orange-400 border-orange-500/20 hover:bg-orange-500/20 transition-colors"
            >
              {{ primaryCategory.name }}
            </NuxtLink>
            <span
              v-else
              class="px-2.5 py-1 rounded font-bold uppercase tracking-wider border bg-orange-500/10 text-orange-400 border-orange-500/20"
            >
              {{ primaryCategory?.name || 'Actualidad' }}
            </span>

            <span class="text-slate-500">•</span>
            <span class="text-slate-300 font-medium flex items-center gap-1">
              <Icon name="lucide:clock" class="w-3.5 h-3.5 text-orange-400" />
              Lectura: {{ estimateReadingLabel(news) }}
            </span>

            <span class="text-slate-500">•</span>
            <span class="text-slate-300 font-medium">
              📅 {{ formattedDate }}
            </span>
          </div>

          <h1 class="text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight leading-tight font-heading">
            {{ news.title }}
          </h1>

          <p v-if="news.excerpt" class="text-lg sm:text-xl text-slate-300 leading-relaxed font-normal">
            {{ news.excerpt }}
          </p>

          <!-- Etiquetas Reales -->
          <div v-if="newsTags.length > 0" class="flex flex-wrap items-center gap-2 pt-1">
            <NuxtLink
              v-for="tag in newsTags"
              :key="tag.slug"
              :to="`/etiqueta/${tag.slug}`"
              class="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 hover:border-orange-500/40 text-xs font-mono text-slate-300 hover:text-orange-300 transition-colors"
            >
              #{{ tag.name }}
            </NuxtLink>
          </div>

          <!-- Firma de Autor -->
          <div class="flex items-center gap-3 pt-4 border-t border-slate-800 text-xs text-slate-400">
            <div aria-hidden="true" class="w-8 h-8 rounded-full bg-gradient-to-br from-orange-600 to-amber-700 flex items-center justify-center font-bold text-white text-xs shadow-inner">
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
              · Redacción News · Contacto: <code class="text-slate-200 font-mono">public@laguialinux.com</code>
            </div>
          </div>
        </header>

        <!-- IMAGEN PRINCIPAL DE LA NOTICIA CON PIE DE FOTO -->
        <div v-if="news.image?.url" class="rounded-2xl overflow-hidden border border-slate-800 bg-[#0f172a] shadow-xl">
          <div class="relative aspect-video sm:aspect-[21/9] w-full bg-slate-950 overflow-hidden">
            <img
              :src="news.image.url"
              :alt="news.image.alt || news.title"
              class="w-full h-full object-cover object-center"
              loading="eager"
            />
          </div>
          <div
            v-if="news.image.title || (news.image as any).caption || (news.image as any).credits"
            class="px-4 py-2.5 bg-[#080c14]/90 text-xs text-slate-400 border-t border-slate-800 flex items-center justify-between gap-2"
          >
            <div class="flex items-center gap-2">
              <Icon name="lucide:info" class="w-4 h-4 text-orange-400 shrink-0" />
              <span>{{ (news.image as any).caption || news.image.title }}</span>
            </div>
            <span v-if="(news.image as any).credits" class="text-[11px] font-mono text-slate-400">
              Foto: {{ (news.image as any).credits }}
            </span>
          </div>
        </div>

        <!-- CUERPO DE LECTURA CONTINUA -->
        <article class="prose prose-invert max-w-none text-slate-300 space-y-6 text-base leading-relaxed pt-2">
          <template v-for="(sec, idx) in sections" :key="sec.id">
            <h2
              v-if="idx > 0 && sec.title"
              class="text-2xl font-bold text-white tracking-tight border-b border-slate-800 pb-2 font-heading mt-8"
            >
              {{ sec.title }}
            </h2>

            <ContentRenderer :content="sec.body || ''" />

            <div v-if="idx === 0" class="my-8 not-prose">
              <AdSlot type="in-article-banner" slot-id="1000000004" />
            </div>
          </template>
        </article>

        <!-- VÍDEO COMPLEMENTARIO YOUTUBE LITE (SI EXISTE EN METADATA) -->
        <section
          v-if="youtubeVideoId"
          class="bg-[#0f172a] border border-slate-800 rounded-2xl p-6 shadow-md"
        >
          <div class="flex items-center justify-between mb-4">
            <h2 class="text-sm font-bold text-white flex items-center gap-2 font-mono uppercase tracking-wider">
              <span class="text-red-500" aria-hidden="true">▶</span> Vídeo Complementario
            </h2>
            <span class="text-xs text-slate-400 font-mono">YouTube</span>
          </div>
          <YouTubeLite :video-id="youtubeVideoId" :title="news.title" />
        </section>

        <!-- FICHEROS ADJUNTOS DESCARGABLES (SI EXISTEN EN API) -->
        <section v-if="downloadableFiles.length > 0" class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            v-for="file in downloadableFiles"
            :key="file.id"
            class="bg-[#0f172a] border border-slate-800 rounded-2xl p-5 flex items-start justify-between"
          >
            <div>
              <span class="text-xs font-mono uppercase font-bold text-orange-400">Adjunto Oficial</span>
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
        </section>

        <!-- FICHA DESTACADA DE FUENTES ORIGINALES -->
        <section
          v-if="sourcesList.length > 0"
          class="bg-[#0f172a] border-l-4 border-orange-500 border border-slate-800 rounded-2xl p-6 mt-8 shadow-sm"
        >
          <h2 class="text-sm font-bold text-white uppercase tracking-wider mb-3 flex items-center gap-2 font-heading">
            <Icon name="lucide:external-link" class="w-4 h-4 text-orange-400" />
            Fuentes Oficiales y Referencias de la Noticia
          </h2>
          <ul class="space-y-2 text-xs">
            <li v-for="(source, i) in sourcesList" :key="i">
              <a
                :href="source.url"
                target="_blank"
                rel="noopener noreferrer nofollow"
                class="text-orange-400 hover:text-orange-300 transition-colors flex items-center gap-1.5 font-mono break-all"
              >
                <span aria-hidden="true">↗</span>
                <span>{{ source.title }}</span>
              </a>
            </li>
          </ul>
        </section>

        <!-- ANCLA DISCRETA A HERRAMIENTAS SYSADMIN EN LAGUIALINUX.COM -->
        <div class="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div class="flex items-center gap-2 text-slate-300">
            <span aria-hidden="true" class="text-base">🛠️</span>
            <span>
              ¿Necesitas calcular permisos chmod, programar un cron o verificar equivalencias?
            </span>
          </div>
          <a
            v-if="isNews"
            :href="`https://${GUIDES_CANONICAL_DOMAIN}/herramientas`"
            class="shrink-0 px-3.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-slate-950 font-bold font-mono transition-colors border border-emerald-500/30"
          >
            Suite de Herramientas Sysadmin →
          </a>
          <NuxtLink
            v-else
            to="/herramientas"
            class="shrink-0 px-3.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-slate-950 font-bold font-mono transition-colors border border-emerald-500/30"
          >
            Suite de Herramientas Sysadmin →
          </NuxtLink>
        </div>

        <!-- BARRA PARA COMPARTIR NOTICIA -->
        <div class="pt-6 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
          <span class="text-xs font-bold uppercase tracking-wider text-slate-400">
            Compartir esta noticia:
          </span>
          <div class="flex flex-wrap items-center gap-2">
            <a
              :href="`https://twitter.com/intent/tweet?text=${encodeURIComponent(news.title)}&url=${encodeURIComponent(canonicalUrl)}&via=raupulus`"
              target="_blank"
              rel="noopener noreferrer"
              class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-mono transition-colors"
            >
              𝕏 Compartir
            </a>
            <a
              :href="`https://t.me/share/url?url=${encodeURIComponent(canonicalUrl)}&text=${encodeURIComponent(news.title)}`"
              target="_blank"
              rel="noopener noreferrer"
              class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-mono transition-colors"
            >
              ✈️ Telegram
            </a>
            <button
              type="button"
              @click="copyShareLink"
              class="px-3 py-1.5 rounded-lg bg-orange-600/20 hover:bg-orange-600 text-orange-400 hover:text-white text-xs font-bold transition-colors border border-orange-500/30 flex items-center gap-1.5 cursor-pointer"
            >
              <Icon name="lucide:link" class="w-3.5 h-3.5" />
              <span>{{ copyShareFeedback ? '¡Enlace copiado!' : 'Copiar enlace' }}</span>
            </button>
          </div>
        </div>

        <!-- NOTICIAS RELACIONADAS -->
        <section v-if="relatedNews.length > 0" class="pt-8 border-t border-slate-800">
          <h2 class="text-lg font-bold text-white font-heading mb-4 flex items-center gap-2">
            <span aria-hidden="true">📰</span> Más Noticias de Actualidad
          </h2>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <template v-for="rel in relatedNews" :key="rel.id">
              <a
                v-if="rel.external"
                :href="rel.href"
                class="bg-slate-900 border border-slate-800 hover:border-orange-500/50 rounded-2xl p-4 transition-all group flex flex-col justify-between"
              >
                <div>
                  <span class="text-[10px] font-mono uppercase font-bold text-orange-400">
                    {{ rel.categoryName }}
                  </span>
                  <h3 class="text-sm font-bold text-white group-hover:text-orange-400 transition-colors mt-1 line-clamp-2">
                    {{ rel.title }}
                  </h3>
                  <p class="text-xs text-slate-300 mt-2 line-clamp-2">{{ rel.excerpt }}</p>
                </div>
                <div class="pt-3 mt-3 border-t border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>Abrir contenido</span>
                  <span aria-hidden="true" class="group-hover:translate-x-1 transition-transform">↗</span>
                </div>
              </a>
              <NuxtLink
                v-else
                :to="rel.href"
                class="bg-slate-900 border border-slate-800 hover:border-orange-500/50 rounded-2xl p-4 transition-all group flex flex-col justify-between cursor-pointer"
              >
                <div>
                  <span class="text-[10px] font-mono uppercase font-bold text-orange-400">
                    {{ rel.categoryName }}
                  </span>
                  <h3 class="text-sm font-bold text-white group-hover:text-orange-400 transition-colors mt-1 line-clamp-2">
                    {{ rel.title }}
                  </h3>
                  <p class="text-xs text-slate-300 mt-2 line-clamp-2">{{ rel.excerpt }}</p>
                </div>
                <div class="pt-3 mt-3 border-t border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>Leer noticia</span>
                  <span aria-hidden="true" class="group-hover:translate-x-1 transition-transform">→</span>
                </div>
              </NuxtLink>
            </template>
          </div>
        </section>

        <!-- ANUNCIO MULTIPLEX DE CIERRE -->
        <div class="my-8">
          <AdSlot type="ad-multiplex" slot-id="1000000005" />
        </div>

      </div>
    </template>
  </div>
</template>
