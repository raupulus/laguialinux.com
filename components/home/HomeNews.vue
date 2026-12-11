<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { CategoryResource, ContentResource } from '~/types'
import { estimateReadingLabel, extractContentTags, resolveContentKind } from '~/utils/contentRouting'
import {
  getPreservedAsyncData,
  rememberPreservedAsyncData,
  waitForHydrationComplete,
} from '~/utils/asyncDataFallback'
import { formatDate, formatRelativeDate } from '~/utils/formatters'

const nuxtApp = useNuxtApp()
const { platform } = usePlatform()
const api = useApiClient()

const copiedSlug = ref<string | null>(null)
const isHydrated = ref(false)
const newsletterEmail = ref('')
const newsletterPrivacy = ref(false)
const newsletterStatus = ref<'idle' | 'submitting' | 'success' | 'error'>('idle')
const newsletterFeedback = ref('')

// =============================================================================
// Carga dinámica de noticias, tendencias y categorías desde API V2
// =============================================================================
interface NewsHomePayload {
  items: ContentResource[]
  highlights: any
  categories: CategoryResource[]
}

const homeFeedKey = `home-news-feed-${platform.value.slug}`

const newsHomeCache = useState<NewsHomePayload>(`home-news-cache-${platform.value.slug}`, () => ({
  items: [],
  highlights: null,
  categories: [],
}))

const hasAnyNewsHomeData = (candidate: NewsHomePayload | null | undefined): boolean => {
  if (!candidate || typeof candidate !== 'object') return false
  return (
    (Array.isArray(candidate.items) && candidate.items.length > 0) ||
    Boolean(candidate.highlights) ||
    (Array.isArray(candidate.categories) && candidate.categories.length > 0)
  )
}

const {
  data: newsHomeData,
  refresh: refreshNewsHome,
} = await useAsyncData<NewsHomePayload>(
  homeFeedKey,
  async () => {
    const prev = getPreservedAsyncData<NewsHomePayload>(nuxtApp, homeFeedKey, hasAnyNewsHomeData)
    const fallbackItems = (prev?.items?.length ? prev.items : newsHomeCache.value.items) || []
    const fallbackHighlights = prev?.highlights || newsHomeCache.value.highlights || null
    const fallbackCategories = (prev?.categories?.length ? prev.categories : newsHomeCache.value.categories) || []

    const fetchNewsList = async (): Promise<ContentResource[]> => {
      try {
        const res = await api.getContents({ type: 'news', per_page: 12, sort: '-published_at' })
        if (Array.isArray(res?.data) && res.data.length > 0) return res.data
      } catch {
        // Fallback abajo
      }
      return []
    }

    const fetchHighlights = async () => {
      try {
        const res = await api.getHighlights({ type: 'all', limit: 6 })
        return res?.data || null
      } catch {
        return null
      }
    }

    const fetchCategories = async (): Promise<CategoryResource[]> => {
      try {
        const res = await api.getCategories()
        if (Array.isArray(res?.data) && res.data.length > 0) return res.data
      } catch {
        // Fallback abajo
      }
      return []
    }

    const [items, highlights, categories] = await Promise.all([
      fetchNewsList(),
      fetchHighlights(),
      fetchCategories(),
    ])

    const merged: NewsHomePayload = {
      items: items.length > 0 ? items : fallbackItems,
      highlights: highlights || fallbackHighlights,
      categories: categories.length > 0 ? categories : fallbackCategories,
    }
    if (hasAnyNewsHomeData(merged)) {
      newsHomeCache.value = merged
      rememberPreservedAsyncData(nuxtApp, homeFeedKey, merged, hasAnyNewsHomeData)
    }
    return merged
  }
)

// Al navegar vía SPA hacia `/` desde otra ruta (ej. `/noticia/[slug]`), Nuxt hidrata
// `newsHomeData` directamente desde `/_payload.json` sin ejecutar el handler ni poblar `useState`.
// Registramos esa instantánea inmediatamente antes de que `onMounted` dispare `refreshNewsHome()`.
if (hasAnyNewsHomeData(newsHomeData.value)) {
  newsHomeCache.value = newsHomeData.value!
  rememberPreservedAsyncData(nuxtApp, homeFeedKey, newsHomeData.value, hasAnyNewsHomeData)
}

let isNewsHomeUnmounted = false

onMounted(async () => {
  isHydrated.value = true
  await waitForHydrationComplete(nuxtApp)
  if (!isNewsHomeUnmounted) {
    // Revalidación en vivo contra la API V2 en despliegues estáticos SSG
    refreshNewsHome()
  }
})

onUnmounted(() => {
  isNewsHomeUnmounted = true
})

const apiNewsOnly = computed<ContentResource[]>(() => {
  const remote = newsHomeData.value?.items
  return Array.isArray(remote) ? remote : []
})

const allNews = computed<ContentResource[]>(() => {
  return apiNewsOnly.value
})

const extractHighlightList = (bucket: any): ContentResource[] => {
  if (!bucket) return []
  const filterNewsOnly = (items: ContentResource[]) =>
    items.filter((item) => !item?.type?.slug || resolveContentKind(item, 'laguialinux') === 'news')

  if (Array.isArray(bucket)) return filterNewsOnly(bucket as ContentResource[])
  if (Array.isArray(bucket.news)) return filterNewsOnly(bucket.news as ContentResource[])
  return []
}

const featuredFromApi = computed<ContentResource[]>(() => {
  return extractHighlightList(newsHomeData.value?.highlights?.featured)
})

const leadNews = computed<ContentResource | undefined>(() => {
  return featuredFromApi.value[0] || allNews.value[0]
})

const secondaryNews = computed<ContentResource[]>(() => {
  const leadSlug = leadNews.value?.slug
  return allNews.value.filter((n) => n.slug !== leadSlug).slice(0, 3)
})

const feedNews = computed<ContentResource[]>(() => {
  const usedSlugs = new Set<string>([
    ...(leadNews.value?.slug ? [leadNews.value.slug] : []),
    ...secondaryNews.value.map((n) => n.slug),
  ])
  const remaining = allNews.value.filter((n) => !usedSlugs.has(n.slug))
  return remaining.length > 0 ? remaining : allNews.value
})

const trendingNews = computed<ContentResource[]>(() => {
  const trendApi = extractHighlightList(newsHomeData.value?.highlights?.trend)
  if (trendApi.length > 0) return trendApi.slice(0, 4)
  return [...allNews.value]
    .sort((a, b) => (b.views_count || 0) - (a.views_count || 0))
    .slice(0, 4)
})

const filterCategories = computed<CategoryResource[]>(() => {
  const remote = newsHomeData.value?.categories
  if (Array.isArray(remote) && remote.length > 0) {
    const withContents = remote.filter((c) => Number(c.contents_count || 0) > 0)
    const source = withContents.length > 0 ? withContents : remote
    return source.slice(0, 6)
  }
  return []
})

const getNewsImage = (item: any, fallback = '/assets/img/covers/hero_news.webp'): string => {
  return item?.image?.thumbnails?.large || item?.image?.thumbnails?.medium || item?.image?.url || fallback
}

const getNewsThumb = (item: any, fallback = '/assets/img/covers/hero_news.webp'): string => {
  return item?.image?.thumbnails?.small || item?.image?.thumbnails?.medium || item?.image?.url || fallback
}

const getNewsCategory = (item: any): string => {
  return (
    item?.taxonomies?.categories?.find((c: any) => c.is_main)?.name ||
    item?.taxonomies?.categories?.[0]?.name ||
    item?.category?.name ||
    item?.categoryName ||
    item?.type?.name ||
    'Actualidad'
  )
}

const getNewsTags = (item: any): string[] => {
  const tags = extractContentTags(item)
  if (tags.length > 0) {
    return tags.slice(0, 3).map((t) => t.slug)
  }
  return []
}

// Evita Hydration Mismatch en SSG: SSR e hidratación inicial usan fecha determinista (Europe/Madrid)
// y solo tras `onMounted` se actualiza a marca temporal relativa ("Hace X horas").
const formatHydrationSafeDate = (dateStr?: string | null): string => {
  if (!dateStr) return 'Reciente'
  if (!isHydrated.value) {
    return formatDate(dateStr) || 'Reciente'
  }
  return formatRelativeDate(dateStr)
}

const handleCopyNewsLink = async (slug: string) => {
  if (import.meta.client && navigator.clipboard) {
    const url = `${window.location.origin}/noticia/${slug}`
    try {
      await navigator.clipboard.writeText(url)
      copiedSlug.value = slug
      setTimeout(() => {
        if (copiedSlug.value === slug) {
          copiedSlug.value = null
        }
      }, 2000)
    } catch {
      // Fallback si clipboard falla
    }
  }
}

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
    newsletterFeedback.value = err?.message || 'No se pudo procesar la suscripción en este momento.'
  }
}
</script>

<template>
  <div>
    <!-- BANNER ÚLTIMA HORA (BREAKING NEWS TICKER) -->
    <div v-if="leadNews" class="bg-slate-900/90 border-b border-slate-800 text-xs px-4 py-2">
      <div class="max-w-7xl mx-auto flex items-center justify-between gap-3">
        <div class="flex items-center gap-2 overflow-hidden">
          <span class="px-2 py-0.5 rounded bg-red-600 text-white font-black font-mono uppercase text-[10px] shrink-0 tracking-wider animate-pulse">
            Última Hora
          </span>
          <span class="text-slate-200 truncate text-xs">
            {{ leadNews.title }}
          </span>
        </div>
        <NuxtLink :to="`/noticia/${leadNews.slug}`" class="shrink-0 text-red-300 hover:text-white font-bold underline font-mono text-[11px]">
          Leer noticia →
        </NuxtLink>
      </div>
    </div>

    <!-- MONITOR DE ALERTAS CVE CRÍTICAS REACTIVO (4.13 - SOLO ALERTAS REALES ÚLTIMAS 72H) -->
    <div class="mt-4">
      <CveAlertBanner :news-items="apiNewsOnly" />
    </div>

    <!-- WIDGET KERNEL WATCHER (4.12 - CLIENT-SIDE AUTOMATIZADO SIN NODEJS) -->
    <div class="max-w-7xl mx-auto w-full px-4 mt-3">
      <KernelWatcherWidget />
    </div>

    <!-- BANNER ADSENSE TOP DISPLAY (728x90) -->
    <div class="max-w-7xl mx-auto w-full px-4 mt-4">
      <AdSlot type="header-leaderboard" slot-id="1000000001" />
    </div>

    <!-- MAIN CONTENT -->
    <div class="max-w-7xl mx-auto w-full px-4 lg:px-8 py-8 flex-1 space-y-12">

      <!-- ESTADO INICIAL CUANDO AÚN NO HAY NOTICIAS EN LA API -->
      <section v-if="!leadNews && allNews.length === 0" class="rounded-3xl border border-slate-800 bg-slate-900/80 p-8 sm:p-12 text-center">
        <span class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-500/10 border border-orange-500/30 text-orange-400 font-mono text-xs mb-4">
          Noticias La Guía Linux
        </span>
        <h1 class="font-heading text-2xl sm:text-4xl font-black text-white mb-3">
          Actualidad GNU/Linux, Ciberseguridad y Software Libre
        </h1>
        <p class="text-slate-400 text-sm max-w-xl mx-auto">
          Consultando las últimas publicaciones desde la API en tiempo real...
        </p>
      </section>

      <!-- 1. PORTADA EDITORIAL (HERO LEAD STORY + STACK SECUNDARIO) -->
      <section v-if="leadNews" class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

        <!-- NOTICIA PRINCIPAL DE PORTADA (LEAD STORY) -->
        <article class="lg:col-span-8 bg-slate-900 border border-slate-800 hover:border-orange-500/50 rounded-3xl overflow-hidden transition-all duration-300 shadow-2xl group flex flex-col justify-between">
          <div class="relative aspect-video sm:aspect-[21/9] w-full bg-slate-950 overflow-hidden">
            <div class="absolute inset-0 bg-gradient-to-t from-slate-900 via-transparent to-transparent z-10"></div>
            <img
              :src="getNewsImage(leadNews)"
              width="1280"
              height="720"
              :alt="leadNews.image?.alt || leadNews.title"
              class="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-500"
            >
            <div class="absolute top-4 left-4 z-20 flex items-center gap-2">
              <span class="px-3 py-1 rounded-full bg-orange-600 text-white font-black text-xs uppercase tracking-wider shadow-lg">
                {{ getNewsCategory(leadNews) }}
              </span>
              <span class="px-2.5 py-1 rounded-full bg-slate-950/80 backdrop-blur text-slate-300 text-[11px] font-mono border border-slate-700">
                Portada
              </span>
            </div>
          </div>

          <div class="p-6 sm:p-8 space-y-4">
            <div class="flex flex-wrap items-center gap-3 text-xs text-slate-300 font-mono font-medium">
              <span>⏱️ {{ estimateReadingLabel(leadNews) }}</span>
              <span class="text-slate-500">·</span>
              <span class="text-orange-400 font-bold">{{ formatHydrationSafeDate(leadNews.published_at) }}</span>
              <span class="text-slate-500">·</span>
              <span>Por Raúl Caro Pastorino</span>
            </div>

            <h1 class="font-heading text-2xl sm:text-4xl font-black text-white group-hover:text-orange-400 transition-colors leading-tight">
              <NuxtLink :to="`/noticia/${leadNews.slug}`">
                {{ leadNews.title }}
              </NuxtLink>
            </h1>

            <p class="text-slate-300 text-sm sm:text-base leading-relaxed line-clamp-3 font-normal">
              {{ leadNews.excerpt || leadNews.seo_description }}
            </p>

            <div class="pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div class="flex flex-wrap gap-2 text-xs font-mono">
                <span
                  v-for="tag in getNewsTags(leadNews)"
                  :key="tag"
                  class="text-slate-400 bg-slate-950 border border-slate-800/80 px-2.5 py-1 rounded-lg"
                >
                  #{{ tag }}
                </span>
              </div>
              <NuxtLink :to="`/noticia/${leadNews.slug}`" class="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-bold text-xs transition-colors flex items-center gap-1.5 shadow-md">
                <span>Leer Noticia Completa</span>
                <span>→</span>
              </NuxtLink>
            </div>
          </div>
        </article>

        <!-- STACK LATERAL DE TITULARES DESTACADOS -->
        <div class="lg:col-span-4 space-y-4">
          <div class="text-xs font-mono uppercase tracking-wider text-slate-400 font-bold px-1 flex items-center justify-between">
            <span>Actualidad Destacada</span>
            <span class="text-amber-400">En Tiempo Real</span>
          </div>

          <article
            v-for="sec in secondaryNews"
            :key="sec.id || sec.slug"
            class="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl p-5 transition-all group shadow-lg"
          >
            <div class="flex items-center justify-between gap-2 text-xs mb-2">
              <span class="px-2 py-0.5 rounded bg-orange-500/10 text-orange-400 font-bold border border-orange-500/20 text-[10px] font-mono">
                {{ getNewsCategory(sec) }}
              </span>
              <span class="text-[11px] text-slate-300 font-mono font-medium">
                {{ formatHydrationSafeDate(sec.published_at) }}
              </span>
            </div>
            <h3 class="font-heading text-base font-bold text-white group-hover:text-orange-400 transition-colors leading-snug mb-2">
              <NuxtLink :to="`/noticia/${sec.slug}`">
                {{ sec.title }}
              </NuxtLink>
            </h3>
            <p class="text-xs text-slate-400 line-clamp-2 leading-relaxed font-normal">
              {{ sec.excerpt || sec.seo_description }}
            </p>
          </article>
        </div>
      </section>

      <!-- 2. PÍLDORAS DE FILTRADO RÁPIDO POR SECCIÓN -->
      <div class="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-800 text-xs">
        <span class="text-slate-300 font-semibold uppercase tracking-wider text-[11px] whitespace-nowrap mr-1">Filtrar flujo:</span>
        <NuxtLink to="/" class="px-3.5 py-1.5 rounded-full bg-orange-600 text-white font-bold whitespace-nowrap shadow-sm shadow-orange-500/20">
          Todas las noticias
        </NuxtLink>
        <NuxtLink
          v-for="cat in filterCategories"
          :key="cat.slug"
          :to="`/categoria/${cat.slug}`"
          class="px-3.5 py-1.5 rounded-full bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white whitespace-nowrap transition-colors border border-slate-800"
        >
          {{ cat.name }}
        </NuxtLink>
      </div>

      <!-- 3. FEED DE NOTICIAS CRONOLÓGICAS (LATEST) + SIDEBAR TENDENCIAS -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-8">

        <!-- FLUJO DE NOTICIAS PERIODÍSTICAS CON TARJETAS POP-OUT ESTILO EDITORIAL -->
        <section class="lg:col-span-8 space-y-10 pl-0 md:pl-10">
          <div class="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 class="font-heading text-xl sm:text-2xl font-black text-white flex items-center gap-2.5">
              <span class="w-3 h-3 rounded-full bg-orange-500 shadow-sm shadow-orange-500/50"></span>
              Últimas Noticias de la Comunidad
            </h2>
            <span class="text-xs text-slate-400 font-mono">Actualizado continuamente</span>
          </div>

          <div class="space-y-10">
            <template v-for="(item, idx) in feedNews" :key="item.id || item.slug">
              <article class="group rounded-3xl bg-slate-900 border border-slate-700/80 shadow-2xl relative overflow-visible hover:border-orange-500/50 transition-all duration-300">
                <div class="grid grid-cols-1 md:grid-cols-[auto_1fr_auto] items-stretch">

                  <!-- COLUMNA IZQUIERDA: IMAGEN POP-OUT LATERAL -->
                  <div class="p-6 md:py-8 flex items-center justify-center">
                    <div class="w-36 h-36 sm:w-44 sm:h-44 pop-img-horizontal rounded-3xl bg-slate-950 p-1.5 border-4 border-slate-800 shadow-2xl shadow-orange-500/10 flex items-center justify-center shrink-0 overflow-hidden">
                      <img
                        :src="getNewsThumb(item)"
                        width="176"
                        height="176"
                        :alt="item.image?.alt || item.title"
                        loading="lazy"
                        class="w-full h-full object-cover rounded-2xl"
                      >
                    </div>
                  </div>

                  <!-- COLUMNA CENTRAL: CONTENIDO PRINCIPAL -->
                  <div class="p-6 md:py-8 md:pl-2 md:pr-6 flex flex-col justify-center">
                    <div class="flex flex-wrap items-center gap-2.5 mb-2.5">
                      <span class="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-orange-500/20 text-orange-400 border border-orange-500/30">
                        {{ getNewsCategory(item) }}
                      </span>
                      <span class="text-slate-300 text-xs italic font-serif font-medium">
                        {{ formatDate(item.published_at) || 'Reciente' }}
                      </span>
                      <span class="text-slate-500">•</span>
                      <span class="text-slate-300 text-xs font-mono font-medium">
                        {{ estimateReadingLabel(item) }}
                      </span>
                    </div>

                    <h3 class="font-heading font-black text-xl lg:text-2xl text-white group-hover:text-orange-400 transition-colors leading-snug mb-3">
                      <NuxtLink :to="`/noticia/${item.slug}`">
                        {{ item.title }}
                      </NuxtLink>
                    </h3>

                    <p class="text-slate-300 text-xs sm:text-sm leading-relaxed mb-5 font-normal line-clamp-3">
                      {{ item.excerpt || item.seo_description }}
                    </p>

                    <div class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/80">
                      <NuxtLink :to="`/noticia/${item.slug}`" class="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-bold text-xs shadow-md transition-colors">
                        <span>Leer noticia completa</span>
                        <span>→</span>
                      </NuxtLink>
                      <div v-if="(item.views_count ?? 0) > 0" class="flex items-center gap-3 text-xs text-slate-300 font-mono font-medium">
                        <span>👁 {{ item.views_count?.toLocaleString('es-ES') }} lecturas</span>
                      </div>
                    </div>
                  </div>

                  <!-- COLUMNA DERECHA: SIDEBAR DE ACCIONES -->
                  <aside aria-label="Acciones de la noticia" class="bg-slate-950/80 border-t md:border-t-0 md:border-l border-slate-800/80 rounded-b-3xl md:rounded-b-none md:rounded-r-3xl px-3 py-6 flex md:flex-col items-center justify-around gap-4 text-slate-400">
                    <button
                      type="button"
                      @click="handleCopyNewsLink(item.slug)"
                      :title="copiedSlug === item.slug ? '¡Enlace copiado!' : 'Copiar enlace'"
                      class="p-2 rounded-xl hover:bg-slate-800 transition-all text-base min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
                      :class="copiedSlug === item.slug ? 'text-emerald-400 bg-emerald-500/10' : 'hover:text-white'"
                      aria-label="Copiar enlace"
                    >
                      <span v-if="copiedSlug === item.slug">✓</span>
                      <span v-else>🔗</span>
                    </button>
                    <NuxtLink to="/feeds" title="Canal RSS" class="p-2 rounded-xl hover:bg-slate-800 hover:text-amber-400 transition-all text-base min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label="Canal RSS">
                      📡
                    </NuxtLink>
                    <NuxtLink :to="`/noticia/${item.slug}`" title="Leer noticia" class="p-2 rounded-xl hover:bg-slate-800 hover:text-emerald-400 transition-all text-base min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label="Abrir noticia">
                      📰
                    </NuxtLink>
                  </aside>

                </div>
              </article>

              <!-- BANNER ADSENSE IN-FEED (ANTI-CLS) tras la 2ª noticia -->
              <div v-if="idx === 1" class="my-6">
                <AdSlot type="ad-in-feed" slot-id="1000000003" />
              </div>
            </template>
          </div>
        </section>

        <!-- BARRA LATERAL NEWS (TENDENCIAS 72H + BOLETÍN + ADSENSE) -->
        <aside class="lg:col-span-4 space-y-6">

          <!-- Tendencias (Ranking de Lectura 72h) -->
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
            <div class="flex items-center justify-between mb-4 pb-3 border-b border-slate-800">
              <h3 class="font-heading text-sm font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
                <span class="text-orange-500">🔥</span> Lo Más Leído (72 horas)
              </h3>
              <span class="text-[10px] font-mono text-slate-400">Tendencia</span>
            </div>

            <div v-if="trendingNews.length > 0" class="space-y-4 text-xs">
              <NuxtLink
                v-for="(trend, tIdx) in trendingNews"
                :key="trend.id || trend.slug"
                :to="`/noticia/${trend.slug}`"
                class="flex items-start gap-3 group"
              >
                <span
                  class="font-mono font-black text-base"
                  :class="tIdx === 0 ? 'text-orange-500' : 'text-slate-400 group-hover:text-orange-400 transition-colors'"
                >
                  {{ String(tIdx + 1).padStart(2, '0') }}
                </span>
                <div>
                  <h4 class="font-heading font-semibold text-slate-200 group-hover:text-orange-400 transition-colors leading-snug line-clamp-2">
                    {{ trend.title }}
                  </h4>
                  <div class="text-[11px] text-slate-300 font-mono mt-0.5">
                    {{ formatHydrationSafeDate(trend.published_at) }}
                    <template v-if="trend.views_count"> · {{ trend.views_count.toLocaleString('es-ES') }} lecturas</template>
                  </div>
                </div>
              </NuxtLink>
            </div>
            <p v-else class="text-xs text-slate-400 font-mono">
              Sincronizando tendencias recientes...
            </p>
          </div>

          <!-- BOLETÍN DE NOTICIAS -->
          <div class="bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 border border-orange-500/30 rounded-2xl p-6 shadow-xl">
            <div class="flex items-center gap-2 text-xs font-mono text-orange-400 font-bold mb-2">
              <span>⚡</span> Resumen Semanal News
            </div>
            <h3 class="font-heading text-base font-bold text-white mb-2">Las noticias clave de Linux sin ruido</h3>
            <p class="text-xs text-slate-300 mb-4 leading-relaxed font-normal">
              Cada viernes un boletín condensado con los parches del kernel, lanzamientos de distros y alertas de seguridad. Sin spam.
            </p>
            <form class="space-y-3" @submit.prevent="handleNewsletterSubmit">
              <label for="home-news-newsletter-email" class="sr-only">Correo electrónico para el boletín de noticias</label>
              <input
                id="home-news-newsletter-email"
                v-model="newsletterEmail"
                type="email"
                autocomplete="email"
                required
                placeholder="tu-correo@ejemplo.com"
                class="w-full bg-slate-950 border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 placeholder-slate-400 focus:outline-none focus:border-orange-500 font-mono"
              >
              <label for="home-news-newsletter-privacy" class="flex items-start gap-2 text-[11px] text-slate-400 cursor-pointer leading-snug">
                <input
                  id="home-news-newsletter-privacy"
                  v-model="newsletterPrivacy"
                  type="checkbox"
                  required
                  class="mt-0.5 rounded border-slate-700 bg-slate-950 text-orange-500 focus:ring-orange-500"
                >
                <span>Acepto la <NuxtLink to="/privacidad" class="text-orange-400 hover:underline">política de privacidad</NuxtLink>.</span>
              </label>
              <button
                type="submit"
                :disabled="newsletterStatus === 'submitting'"
                class="w-full py-2.5 bg-orange-600 hover:bg-orange-500 disabled:opacity-60 text-white font-bold rounded-xl text-xs transition-colors font-mono uppercase tracking-wider shadow-md cursor-pointer"
              >
                {{ newsletterStatus === 'submitting' ? 'Enviando...' : 'Suscribirme a News' }}
              </button>
              <p
                v-if="newsletterFeedback"
                class="text-[11px] font-mono"
                :class="newsletterStatus === 'success' ? 'text-emerald-400' : 'text-red-400'"
              >
                {{ newsletterFeedback }}
              </p>
            </form>
          </div>

          <!-- ESPACIO PUBLICITARIO SIDEBAR (300x250) -->
          <AdSlot type="sidebar-rectangle" slot-id="1000000002" :sticky="true" />

        </aside>

      </div>

    </div>
  </div>
</template>
