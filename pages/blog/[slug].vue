<script setup lang="ts">
/**
 * pages/blog/[slug].vue
 * Lector de Artículos del Blog Técnico de La Guía Linux (100% API V2)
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

const postSlug = computed(() => {
  try {
    return decodeURIComponent(String(route.params.slug || ''))
  } catch {
    return String(route.params.slug || '')
  }
})

const fetchCompleted = ref(false)
const notFoundOnApi = ref(false)
let lastClientFetchAt = 0

const postAsyncKey = computed(() => `blog-post-${platform.value.slug}-${postSlug.value}`)
const isValidPostDetail = (
  candidate: ContentDetailResource | null | undefined
): candidate is ContentDetailResource =>
  Boolean(
    candidate &&
      typeof candidate === 'object' &&
      String(candidate.slug || '').toLowerCase() === postSlug.value.toLowerCase()
  )

const {
  data: postData,
  status,
  refresh: refreshPost,
} = await useAsyncData<ContentDetailResource | null>(
  postAsyncKey,
  async () => {
    const activeKey = postAsyncKey.value
    const prevDetail = getPreservedAsyncData<ContentDetailResource>(
      nuxtApp,
      activeKey,
      isValidPostDetail
    )
    if (import.meta.client) lastClientFetchAt = Date.now()
    try {
      const res = await api.getContentBySlug(postSlug.value, {
        include: 'pages,taxonomies,seo,metadata,files,related',
        format: 'editorjs',
      })
      fetchCompleted.value = true
      if (res?.data) {
        const detail = res.data
        if (Array.isArray(detail.pages) && detail.pages.length > 0) {
          detail.pages = await Promise.all(
            detail.pages.map(async (p, idx): Promise<ContentPageResource> => {
              if (p.body) return p
              if (idx === 0 && detail.first_page?.body) {
                return { ...p, body: detail.first_page.body }
              }
              try {
                const pageIdentifier = p.slug || String(p.order ?? idx + 1)
                const pageRes = await api.getContentPage(postSlug.value, pageIdentifier, {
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
        }
        notFoundOnApi.value = false
        rememberPreservedAsyncData(nuxtApp, activeKey, detail, isValidPostDetail)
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
        isValidPostDetail
      )
      notFoundOnApi.value = fallback.notFound
      return fallback.data
    }
  },
  { watch: [postSlug] }
)

if (postData.value) {
  fetchCompleted.value = true
  rememberPreservedAsyncData(nuxtApp, postAsyncKey.value, postData.value, isValidPostDetail)
}

// En prerender/SSR lanzamos 404 inmediato si el artículo no existe
if (import.meta.server && !postData.value) {
  throw createError({
    statusCode: 404,
    statusMessage: `Artículo "${postSlug.value}" no encontrado en el blog`,
    fatal: true,
  })
}

const checkClientPostExists = () => {
  if (!import.meta.client) return
  if (status.value === 'pending' || !fetchCompleted.value) return
  if (postData.value) {
    const kind = resolveContentKind(postData.value, 'laguialinux')
    if (kind !== 'blog' || isNews.value) {
      const targetHref = resolveContentHref(postData.value, platform.value.slug)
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
  if (!postData.value && notFoundOnApi.value) {
    showError({
      statusCode: 404,
      statusMessage: `Artículo "${postSlug.value}" no encontrado en el blog`,
      fatal: false,
    })
  }
}

watch([postSlug, fetchCompleted, () => status.value], () => {
  checkClientPostExists()
})

const post = computed(() => (isValidPostDetail(postData.value) ? postData.value : null))

const primaryCategory = computed(() => extractPrimaryCategory(post.value))
const postTags = computed(() => extractContentTags(post.value))

const postSections = computed<ContentPageResource[]>(() => {
  const p = post.value
  if (!p) return []
  if (Array.isArray(p.pages) && p.pages.length > 0) {
    const withBodies = p.pages.filter((page) => Boolean(page.body))
    if (withBodies.length > 0) return withBodies
  }
  if (p.first_page) return [p.first_page]
  return p.pages || []
})

const youtubeVideoId = computed<string>(() => {
  const meta = (post.value?.metadata || {}) as any
  return extractYouTubeVideoId(meta.youtube_video_id || meta.youtube_video)
})

const downloadableFiles = computed<ContentFileResource[]>(() => {
  const topFiles = Array.isArray(post.value?.files) ? post.value!.files : []
  return topFiles.filter((f) => !f.is_image && Boolean(f.url))
})

const repositoryUrl = computed<string | null>(() => {
  const meta = (post.value?.metadata || {}) as any
  return meta.gitlab || meta.github || meta.github_repo || null
})

const officialWebUrl = computed<string | null>(() => {
  const meta = (post.value?.metadata || {}) as any
  return meta.web || null
})

const formattedDate = computed(() => {
  if (!post.value?.published_at) return 'Reciente'
  try {
    return new Date(post.value.published_at).toLocaleDateString('es-ES', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/Madrid',
    })
  } catch {
    return post.value.published_at
  }
})

// Artículos relacionados reales desde `post.related` o catálogo del blog en API V2
const relatedPostsAsyncKey = `blog-related-${platform.value.slug}`
const isValidRelatedPosts = (items: unknown): items is ContentResource[] =>
  Array.isArray(items) && items.length > 0
const { data: fallbackRelatedData, refresh: refreshRelated } = await useAsyncData<
  ContentResource[]
>(relatedPostsAsyncKey, async () => {
  const prevRelated = getPreservedAsyncData<ContentResource[]>(
    nuxtApp,
    relatedPostsAsyncKey,
    isValidRelatedPosts
  )
  try {
    const res = await api.getContents({ type: 'blog', per_page: 5, sort: '-published_at' })
    if (Array.isArray(res?.data)) {
      rememberPreservedAsyncData(nuxtApp, relatedPostsAsyncKey, res.data, isValidRelatedPosts)
      return res.data
    }
    if (isUnmodifiedEmptyResponse(res) && prevRelated) return prevRelated
    return []
  } catch (err) {
    const fallback = resolveAsyncDataErrorFallback<ContentResource[]>(
      err,
      nuxtApp,
      relatedPostsAsyncKey,
      isValidRelatedPosts
    )
    return fallback.data ?? []
  }
})

if (isValidRelatedPosts(fallbackRelatedData.value)) {
  rememberPreservedAsyncData(nuxtApp, relatedPostsAsyncKey, fallbackRelatedData.value)
}

const relatedPosts = computed<ContentResource[]>(() => {
  const fromDetail = (post.value as any)?.related
  if (Array.isArray(fromDetail) && fromDetail.length > 0) {
    return fromDetail.filter((p: any) => p?.slug && p.slug !== postSlug.value).slice(0, 3)
  }
  return (fallbackRelatedData.value || [])
    .filter((p) => p.slug !== postSlug.value)
    .slice(0, 3)
})

// URL canónica estricta en laguialinux.com
const canonicalUrl = computed(() => `https://${GUIDES_CANONICAL_DOMAIN}/blog/${postSlug.value}`)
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
  await waitForHydrationComplete(nuxtApp)
  if (isComponentUnmounted) return
  if (Date.now() - lastClientFetchAt > 3000) {
    await refreshPost()
    if (!isComponentUnmounted) {
      refreshRelated()
    }
  }
  if (!isComponentUnmounted) {
    checkClientPostExists()
  }
})

onUnmounted(() => {
  isComponentUnmounted = true
})

// SEO y Marcado Estructurado con useSeoEngine consumiendo `seo.*` de API V2
useSeoEngine(() => {
  const p = post.value
  const seoBlock = p?.seo
  const cat = primaryCategory.value
  return {
    title: seoBlock?.title || p?.seo_title || p?.title || 'Artículo del Blog',
    ogTitle: seoBlock?.og_title || seoBlock?.title || p?.seo_title || p?.title,
    description:
      seoBlock?.description ||
      p?.seo_description ||
      p?.excerpt ||
      'Artículo técnico en el blog de La Guía Linux',
    keywords: seoBlock?.keywords || (postTags.value.length > 0 ? postTags.value.map((t) => t.name) : null),
    robotsDirective: seoBlock?.robots || undefined,
    canonicalUrl: seoBlock?.canonical_url || canonicalUrl.value,
    imageUrl:
      seoBlock?.image ||
      p?.image?.url ||
      `https://${GUIDES_CANONICAL_DOMAIN}/assets/img/covers/cover_blog.webp`,
    imageAlt: seoBlock?.image_alt || p?.image?.alt || p?.title || 'Artículo del blog técnico',
    type: 'article',
    publishedAt: p?.published_at,
    modifiedAt: p?.updated_at || p?.published_at,
    schemaType: 'TechArticle',
    breadcrumbs: [
      { name: 'Inicio', url: `https://${GUIDES_CANONICAL_DOMAIN}/` },
      { name: 'Blog', url: `https://${GUIDES_CANONICAL_DOMAIN}/blog` },
      ...(cat
        ? [{ name: cat.name, url: `https://${GUIDES_CANONICAL_DOMAIN}/categoria/${cat.slug}` }]
        : []),
      { name: p?.title || 'Artículo', url: canonicalUrl.value },
    ],
  }
})
</script>

<template>
  <div class="min-h-screen flex flex-col font-body">

    <!-- ESTADO DE CARGA EN CLIENTE (RUTAS NUEVAS VÍA SPA FALLBACK) -->
    <div v-if="!post && status === 'pending'" class="max-w-4xl mx-auto w-full px-4 lg:px-8 py-16 space-y-6 animate-pulse">
      <div class="h-4 w-48 bg-slate-800 rounded"></div>
      <div class="h-10 w-3/4 bg-slate-800 rounded"></div>
      <div class="h-64 w-full bg-slate-900 rounded-3xl border border-slate-800"></div>
    </div>

    <!-- ESTADO ERROR DE RED -->
    <div v-else-if="!post && !notFoundOnApi" class="max-w-2xl mx-auto px-4 py-20 text-center space-y-4">
      <h1 class="font-heading text-2xl font-bold text-white">No se pudo cargar el artículo</h1>
      <p class="text-sm text-slate-400">Verifica tu conexión con la API e inténtalo nuevamente.</p>
      <button
        type="button"
        @click="refreshPost()"
        class="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-mono text-xs font-bold cursor-pointer"
      >
        Reintentar carga
      </button>
    </div>

    <template v-else-if="post">
      <!-- 1. MIGA DE PAN Y NAVEGACIÓN SUPERIOR -->
      <nav aria-label="Ruta de navegación" class="bg-slate-950 border-b border-slate-800 px-4 lg:px-8 py-2.5">
        <div class="max-w-4xl mx-auto flex items-center justify-between text-xs font-mono text-slate-400">
          <div class="flex items-center gap-2 truncate">
            <NuxtLink to="/" class="hover:text-white transition-colors">Inicio</NuxtLink>
            <span aria-hidden="true">/</span>
            <NuxtLink to="/blog" class="hover:text-rose-400 transition-colors">Blog</NuxtLink>
            <template v-if="primaryCategory">
              <span aria-hidden="true">/</span>
              <NuxtLink :to="`/categoria/${primaryCategory.slug}`" class="hover:text-rose-400 transition-colors">
                {{ primaryCategory.name }}
              </NuxtLink>
            </template>
            <span aria-hidden="true">/</span>
            <span class="text-slate-200 truncate">{{ post.title }}</span>
          </div>

          <NuxtLink
            to="/blog"
            class="px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs shrink-0 transition-colors"
          >
            ← Catálogo del Blog
          </NuxtLink>
        </div>
      </nav>

      <!-- 2. CONTENIDO PRINCIPAL: LECTURA DE ARTÍCULO -->
      <div class="max-w-4xl mx-auto w-full px-4 lg:px-8 py-10 flex-1 space-y-8">

        <!-- ENCABEZADO EDITORIAL -->
        <header class="space-y-4">
          <div class="flex flex-wrap items-center gap-3 text-xs font-mono">
            <NuxtLink
              v-if="primaryCategory"
              :to="`/categoria/${primaryCategory.slug}`"
              class="px-2.5 py-0.5 rounded-full font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30 hover:bg-rose-500/30 transition-colors"
            >
              {{ primaryCategory.name }}
            </NuxtLink>
            <span v-else class="px-2.5 py-0.5 rounded-full font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
              Blog Técnico
            </span>
            <span class="text-slate-500">•</span>
            <span class="text-slate-400">📅 {{ formattedDate }}</span>
            <span class="text-slate-500">•</span>
            <span class="text-slate-400">⏱️ {{ estimateReadingLabel(post) }}</span>
          </div>

          <h1 class="font-heading font-black text-2xl sm:text-4xl lg:text-5xl text-white tracking-tight leading-tight">
            {{ post.title }}
          </h1>

          <p v-if="post.excerpt" class="text-base sm:text-lg text-slate-300 leading-relaxed font-normal">
            {{ post.excerpt }}
          </p>

          <!-- ETIQUETAS REALES -->
          <div v-if="postTags.length > 0" class="flex flex-wrap items-center gap-2 pt-1">
            <NuxtLink
              v-for="tag in postTags"
              :key="tag.slug"
              :to="`/etiqueta/${tag.slug}`"
              class="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 hover:border-rose-500/40 text-xs font-mono text-slate-300 hover:text-rose-300 transition-colors"
            >
              #{{ tag.name }}
            </NuxtLink>
          </div>

          <!-- FIRMA DE AUTOR OFICIAL -->
          <div class="flex items-center justify-between gap-4 pt-4 border-t border-slate-800 text-xs text-slate-400">
            <div class="flex items-center gap-3">
              <div aria-hidden="true" class="w-9 h-9 rounded-full bg-gradient-to-br from-rose-600 to-amber-700 flex items-center justify-center font-bold text-white shadow-inner">
                R
              </div>
              <div>
                Por
                <a
                  href="https://raupulus.dev"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-white font-bold hover:underline"
                >
                  Raúl Caro Pastorino (@raupulus)
                </a>
                <span class="text-slate-400 hidden sm:inline"> · Autor &amp; Sysadmin</span>
              </div>
            </div>

            <button
              type="button"
              @click="copyShareLink"
              class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors font-mono text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span aria-hidden="true">🔗</span>
              <span>{{ copyShareFeedback ? '¡Enlace copiado!' : 'Copiar enlace' }}</span>
            </button>
          </div>
        </header>

        <!-- IMAGEN DE PORTADA DEL ARTÍCULO -->
        <div v-if="post.image?.url" class="rounded-3xl overflow-hidden border border-slate-800 bg-slate-950 shadow-2xl">
          <img
            :src="post.image.url"
            :alt="post.image.alt || post.title"
            class="w-full h-auto max-h-[500px] object-cover"
          />
        </div>

        <!-- VÍDEO COMPLEMENTARIO YOUTUBE LITE (SI EXISTE EN METADATA) -->
        <section
          v-if="youtubeVideoId"
          class="bg-slate-950 border border-slate-800 rounded-2xl p-6 shadow-md"
        >
          <div class="flex items-center justify-between mb-4">
            <h2 class="text-base font-bold text-white flex items-center gap-2 font-mono">
              <span class="text-red-500" aria-hidden="true">▶</span> Vídeo Complementario
            </h2>
            <span class="text-xs text-slate-400 font-mono">YouTube</span>
          </div>
          <YouTubeLite :video-id="youtubeVideoId" :title="post.title" />
        </section>

        <!-- FICHEROS DESCARGABLES Y ENLACES EXTERNOS (SI EXISTEN EN API) -->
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
              <span class="text-xs font-mono uppercase font-bold text-rose-400">Recurso Descargable</span>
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
              <span class="text-xs font-mono text-cyan-400 uppercase font-bold">Repositorio de Código</span>
              <h3 class="text-sm font-bold text-white mt-1">GitLab / GitHub</h3>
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
              <span class="text-xs font-mono text-rose-400 uppercase font-bold">Enlace de Referencia</span>
              <h3 class="text-sm font-bold text-white mt-1">Sitio Oficial</h3>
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

        <!-- CUERPO TÉCNICO RENDERIZADO -->
        <article class="pt-4 space-y-6">
          <template v-for="(sec, idx) in postSections" :key="sec.id || idx">
            <h2
              v-if="idx > 0 && sec.title"
              class="text-2xl font-bold text-white tracking-tight border-b border-slate-800 pb-2 font-heading mt-8"
            >
              {{ sec.title }}
            </h2>
            <ContentRenderer :content="sec.body || ''" />
          </template>
        </article>

        <!-- BARRA DE DIFUSIÓN SOCIAL -->
        <section class="bg-slate-950 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-3 shadow-lg">
          <h2 class="text-xs font-mono font-bold text-slate-400 uppercase tracking-wider">
            Comparte este artículo con la comunidad:
          </h2>
          <div class="flex flex-wrap items-center gap-2">
            <a
              :href="`https://twitter.com/intent/tweet?text=${encodeURIComponent(post.title)}&url=${encodeURIComponent(canonicalUrl)}&via=raupulus`"
              target="_blank"
              rel="noopener noreferrer"
              class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-mono transition-colors"
            >
              𝕏 Compartir
            </a>
            <a
              :href="`https://t.me/share/url?url=${encodeURIComponent(canonicalUrl)}&text=${encodeURIComponent(post.title)}`"
              target="_blank"
              rel="noopener noreferrer"
              class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-mono transition-colors"
            >
              ✈️ Telegram
            </a>
            <a
              :href="`https://api.whatsapp.com/send?text=${encodeURIComponent(post.title + ' ' + canonicalUrl)}`"
              target="_blank"
              rel="noopener noreferrer"
              class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-mono transition-colors"
            >
              💬 WhatsApp
            </a>
            <button
              type="button"
              @click="copyShareLink"
              class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-mono transition-colors cursor-pointer"
            >
              {{ copyShareFeedback ? '✅ Copiado' : '📋 Copiar URL' }}
            </button>
          </div>
        </section>

        <!-- TARJETA BIOGRÁFICA DEL AUTOR -->
        <section class="bg-slate-900/60 border border-slate-800 rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-6 shadow-xl">
          <div aria-hidden="true" class="w-20 h-20 rounded-2xl bg-gradient-to-br from-rose-600 to-amber-700 flex items-center justify-center font-bold text-white text-2xl shadow-xl shrink-0">
            🐧
          </div>
          <div class="space-y-2 text-center sm:text-left flex-1 min-w-0">
            <div class="font-heading font-black text-lg text-white">
              Raúl Caro Pastorino
              <span class="text-xs font-mono font-normal text-rose-400 ml-1">(@raupulus)</span>
            </div>
            <p class="text-xs text-slate-400 leading-relaxed">
              Ingeniero de software y administrador de sistemas. Fundador de La Guía Linux en 2001, divulgando cultura libre, GNU/Linux y automatización de servidores.
            </p>
            <div class="flex flex-wrap items-center justify-center sm:justify-start gap-4 pt-1 text-xs font-mono text-slate-400">
              <a href="https://raupulus.dev" target="_blank" rel="noopener noreferrer" class="text-rose-400 hover:underline">
                🌐 raupulus.dev
              </a>
              <span aria-hidden="true">•</span>
              <a href="mailto:public@raupulus.dev" class="text-slate-300 hover:underline">
                ✉️ public@raupulus.dev
              </a>
            </div>
          </div>
        </section>

        <!-- ARTÍCULOS RELACIONADOS REALES DESDE API V2 -->
        <section v-if="relatedPosts.length > 0" class="pt-8 border-t border-slate-800 space-y-4">
          <h2 class="font-heading font-bold text-lg text-white">
            Otros artículos de la bitácora
          </h2>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <template v-for="rel in relatedPosts" :key="rel.id || rel.slug">
              <a
                v-if="isExternalHref(resolveContentHref(rel, platform.slug))"
                :href="resolveContentHref(rel, platform.slug)"
                class="p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-rose-500/50 transition-all flex flex-col justify-between"
              >
                <div>
                  <span class="text-[10px] font-mono text-rose-400 block mb-1">
                    {{ extractPrimaryCategory(rel)?.name || 'Contenido Relacionado' }}
                  </span>
                  <span class="text-xs font-bold text-white line-clamp-2 block mb-2">
                    {{ rel.title }}
                  </span>
                </div>
                <span class="text-[11px] font-mono text-slate-400">
                  Abrir contenido ↗
                </span>
              </a>
              <NuxtLink
                v-else
                :to="resolveContentHref(rel, platform.slug)"
                class="p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-rose-500/50 transition-all flex flex-col justify-between"
              >
                <div>
                  <span class="text-[10px] font-mono text-rose-400 block mb-1">
                    {{ extractPrimaryCategory(rel)?.name || 'Blog Técnico' }}
                  </span>
                  <span class="text-xs font-bold text-white line-clamp-2 block mb-2">
                    {{ rel.title }}
                  </span>
                </div>
                <span class="text-[11px] font-mono text-slate-400">
                  Leer artículo →
                </span>
              </NuxtLink>
            </template>
          </div>
        </section>

      </div>
    </template>

  </div>
</template>
