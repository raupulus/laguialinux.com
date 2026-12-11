<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import Swiper from 'swiper'
import { Pagination, Navigation } from 'swiper/modules'
import type { ContentResource } from '~/types'
import { estimateReadingLabel, resolveContentHref } from '~/utils/contentRouting'
import {
  getPreservedAsyncData,
  rememberPreservedAsyncData,
  waitForHydrationComplete,
} from '~/utils/asyncDataFallback'
import { formatDate, formatRelativeDate } from '~/utils/formatters'

const nuxtApp = useNuxtApp()
const { platform } = usePlatform()
const api = useApiClient()

const heroQuery = ref('')

const handleHeroSearch = () => {
  const q = heroQuery.value.trim()
  if (q) {
    navigateTo(`/buscar?q=${encodeURIComponent(q)}`)
  }
}

// =============================================================================
// Carga dinámica desde API V2 (con refresco en cliente para despliegue estático)
// =============================================================================
interface GuidesHomePayload {
  guides: ContentResource[]
  news: ContentResource[]
  blog: ContentResource[]
}

const homeFeedKey = `home-guides-feed-${platform.value.slug}`

const homeFeedCache = useState<GuidesHomePayload>(`home-guides-cache-${platform.value.slug}`, () => ({
  guides: [],
  news: [],
  blog: [],
}))

const hasAnyGuidesHomeData = (candidate: GuidesHomePayload | null | undefined): boolean => {
  if (!candidate || typeof candidate !== 'object') return false
  return (
    (Array.isArray(candidate.guides) && candidate.guides.length > 0) ||
    (Array.isArray(candidate.news) && candidate.news.length > 0) ||
    (Array.isArray(candidate.blog) && candidate.blog.length > 0)
  )
}

const {
  data: homeFeedData,
  refresh: refreshHomeFeed,
} = await useAsyncData<GuidesHomePayload>(
  homeFeedKey,
  async () => {
    const prev = getPreservedAsyncData<GuidesHomePayload>(nuxtApp, homeFeedKey, hasAnyGuidesHomeData)
    const fallbackGuides = (prev?.guides?.length ? prev.guides : homeFeedCache.value.guides) || []
    const fallbackNews = (prev?.news?.length ? prev.news : homeFeedCache.value.news) || []
    const fallbackBlog = (prev?.blog?.length ? prev.blog : homeFeedCache.value.blog) || []

    const fetchGuides = async (): Promise<ContentResource[]> => {
      try {
        const res = await api.getContents({ type: 'guide', per_page: 6, sort: '-published_at' })
        if (Array.isArray(res?.data) && res.data.length > 0) return res.data
      } catch {
        // Fallback abajo
      }
      return []
    }

    const fetchNews = async (): Promise<ContentResource[]> => {
      try {
        const res = await api.getContents({ type: 'news', per_page: 6, sort: '-published_at' })
        if (Array.isArray(res?.data) && res.data.length > 0) return res.data
      } catch {
        // Intentar plataforma dedicada 'news' si el backend las separa
      }
      try {
        const resNewsPlatform = await api.getContents(
          { per_page: 6, sort: '-published_at' },
          { platformSlug: 'news' }
        )
        if (Array.isArray(resNewsPlatform?.data) && resNewsPlatform.data.length > 0) {
          return resNewsPlatform.data
        }
      } catch {
        // Fallback abajo
      }
      return []
    }

    const fetchBlog = async (): Promise<ContentResource[]> => {
      try {
        const res = await api.getContents({ type: 'blog', per_page: 6, sort: '-published_at' })
        if (Array.isArray(res?.data) && res.data.length > 0) return res.data
      } catch {
        // Fallback abajo
      }
      return []
    }

    const [guides, news, blog] = await Promise.all([fetchGuides(), fetchNews(), fetchBlog()])
    const merged: GuidesHomePayload = {
      guides: guides.length > 0 ? guides : fallbackGuides,
      news: news.length > 0 ? news : fallbackNews,
      blog: blog.length > 0 ? blog : fallbackBlog,
    }
    if (hasAnyGuidesHomeData(merged)) {
      homeFeedCache.value = merged
      rememberPreservedAsyncData(nuxtApp, homeFeedKey, merged, hasAnyGuidesHomeData)
    }
    return merged
  }
)

if (hasAnyGuidesHomeData(homeFeedData.value)) {
  homeFeedCache.value = homeFeedData.value!
  rememberPreservedAsyncData(nuxtApp, homeFeedKey, homeFeedData.value, hasAnyGuidesHomeData)
}

const latestGuides = computed<ContentResource[]>(() => {
  const remote = homeFeedData.value?.guides
  return Array.isArray(remote) ? remote : []
})

const latestNews = computed<ContentResource[]>(() => {
  const remote = homeFeedData.value?.news
  return Array.isArray(remote) ? remote : []
})

const latestBlogPosts = computed<ContentResource[]>(() => {
  const remote = homeFeedData.value?.blog
  return Array.isArray(remote) ? remote : []
})

const getNewsItemHref = (item: any): string => {
  return resolveContentHref({ ...item, typeSlug: 'news' }, platform.value.slug)
}

const getCardImage = (item: any, fallback: string): string => {
  return item?.image?.thumbnails?.medium || item?.image?.thumbnails?.large || item?.image?.url || fallback
}

const getCardBadge = (item: any, fallback: string): string => {
  return (
    item?.taxonomies?.categories?.[0]?.name ||
    item?.category?.name ||
    item?.subcategoryName ||
    item?.categoryName ||
    item?.type?.name ||
    fallback
  )
}

const getCardMetaLine = (item: any, useExactDate = false): string => {
  const dateLabel = useExactDate
    ? (formatDate(item?.published_at) || 'Reciente')
    : formatRelativeDate(item?.published_at)
  const readTime = estimateReadingLabel(item)
  return `${dateLabel} · ${readTime}`
}

// =============================================================================
// Gestión segura de instancias Swiper (reinicializa al actualizar datos de API)
// =============================================================================
let swiperGuides: Swiper | null = null
let swiperNews: Swiper | null = null
let swiperBlog: Swiper | null = null

const destroySwipers = () => {
  swiperGuides?.destroy(true, true)
  swiperNews?.destroy(true, true)
  swiperBlog?.destroy(true, true)
  swiperGuides = null
  swiperNews = null
  swiperBlog = null
}

const initSwipers = async () => {
  if (!import.meta.client) return
  await nextTick()
  destroySwipers()

  const buildConfig = (
    itemCount: number,
    paginationEl: string,
    nextEl: string,
    prevEl: string
  ) => ({
    modules: [Pagination, Navigation],
    grabCursor: true,
    loop: itemCount > 3,
    speed: 450,
    slidesPerView: 1,
    spaceBetween: 16,
    breakpoints: {
      640: {
        slidesPerView: 2,
        spaceBetween: 20,
      },
      1024: {
        slidesPerView: 3,
        spaceBetween: 24,
      },
    },
    pagination: {
      el: paginationEl,
      clickable: true,
    },
    navigation: {
      nextEl,
      prevEl,
    },
  })

  if (document.querySelector('.swiper-guides')) {
    swiperGuides = new Swiper(
      '.swiper-guides',
      buildConfig(
        latestGuides.value.length,
        '.swiper-pagination-guides',
        '.swiper-button-next-guides',
        '.swiper-button-prev-guides'
      )
    )
  }

  if (document.querySelector('.swiper-news')) {
    swiperNews = new Swiper(
      '.swiper-news',
      buildConfig(
        latestNews.value.length,
        '.swiper-pagination-news',
        '.swiper-button-next-news',
        '.swiper-button-prev-news'
      )
    )
  }

  if (document.querySelector('.swiper-blog')) {
    swiperBlog = new Swiper(
      '.swiper-blog',
      buildConfig(
        latestBlogPosts.value.length,
        '.swiper-pagination-blog',
        '.swiper-button-next-blog',
        '.swiper-button-prev-blog'
      )
    )
  }
}

watch(
  [latestGuides, latestNews, latestBlogPosts],
  () => {
    if (import.meta.client) {
      initSwipers()
    }
  },
  { flush: 'post' }
)

let isHomeUnmounted = false

onMounted(async () => {
  await initSwipers()
  await waitForHydrationComplete(nuxtApp)
  if (isHomeUnmounted) return
  // Revalidación en vivo contra la API V2 en despliegues estáticos SSG
  await refreshHomeFeed()
  if (!isHomeUnmounted) {
    await initSwipers()
  }
})

onUnmounted(() => {
  isHomeUnmounted = true
  destroySwipers()
})
</script>

<template>
  <div>
    <!-- 3. HERO / CABECERA PRINCIPAL -->
    <section class="relative overflow-hidden pt-12 pb-16 border-b border-slate-800/80 bg-gradient-to-b from-slate-900/50 via-[#080c14] to-[#080c14]">
      <div class="absolute inset-0 bg-[radial-gradient(#10b981_1px,transparent_1px)] [background-size:24px_24px] opacity-15 pointer-events-none"></div>
      <div class="max-w-7xl mx-auto px-4 lg:px-8 relative z-10 text-center">

        <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-mono text-xs mb-6 shadow-sm">
          <span>Ecosistema de Software Libre y Administración GNU/Linux</span>
        </div>

        <h1 class="font-heading font-black text-3xl sm:text-5xl lg:text-6xl text-white tracking-tight leading-tight max-w-4xl mx-auto mb-6">
          Aprender, Administrar y Compartir <span class="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-teal-300 to-cyan-400">GNU/Linux</span>
        </h1>

        <p class="text-slate-300 text-base sm:text-lg max-w-2xl mx-auto mb-8 font-normal leading-relaxed">
          Tutoriales técnicos contrastados, chuletas de comandos para la terminal, guías de formateo seguro y herramientas interactivas para sysadmins.
        </p>

        <!-- BUSCADOR CENTRAL CON SUGERENCIAS POPULARES -->
        <div class="max-w-2xl mx-auto mb-6">
          <form @submit.prevent="handleHeroSearch" class="relative flex items-center shadow-2xl rounded-2xl overflow-hidden border border-slate-700/80 bg-slate-900/90 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 transition-all">
            <span class="pl-4 text-slate-400 font-mono text-lg" aria-hidden="true">$</span>
            <input
              v-model="heroQuery"
              type="search"
              aria-label="Buscar guías o comandos"
              placeholder="Ej: systemctl status, fdisk -l, iptables, umask..."
              class="w-full bg-transparent py-4 pl-3 pr-28 text-white placeholder-slate-400 focus:outline-none font-mono text-sm"
            >
            <button type="submit" class="absolute right-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-colors shadow cursor-pointer">
              Buscar
            </button>
          </form>
        </div>

        <!-- PÍLDORAS DE COMANDOS FRECUENTES -->
        <div class="flex flex-wrap items-center justify-center gap-2 text-xs font-mono text-slate-400">
          <span class="text-slate-400 font-medium">Comandos rápidos:</span>
          <NuxtLink to="/buscar?q=systemctl" class="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 hover:text-emerald-400 border border-slate-700/60 transition-colors">systemctl</NuxtLink>
          <NuxtLink to="/buscar?q=fdisk" class="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 hover:text-emerald-400 border border-slate-700/60 transition-colors">fdisk</NuxtLink>
          <NuxtLink to="/buscar?q=iptables" class="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 hover:text-emerald-400 border border-slate-700/60 transition-colors">iptables</NuxtLink>
          <NuxtLink to="/herramientas#chmod" class="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 hover:text-emerald-400 border border-slate-700/60 transition-colors">chmod calc</NuxtLink>
          <NuxtLink to="/buscar?q=btrfs" class="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 hover:text-emerald-400 border border-slate-700/60 transition-colors">btrfs snapshot</NuxtLink>
        </div>

      </div>
    </section>

    <!-- 4. SECCIÓN SWIPER: ÚLTIMAS GUÍAS Y TUTORIALES TÉCNICOS -->
    <section class="py-14 border-b border-slate-800/80 bg-slate-900/30">
      <div class="max-w-7xl mx-auto px-4 lg:px-8">

        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <div class="text-emerald-400 text-xs font-mono uppercase font-bold tracking-wider mb-1">
              Tutoriales y Referencia Técnica
            </div>
            <h2 class="font-heading text-2xl sm:text-3xl font-black text-white tracking-tight">
              Últimas Guías de Administración y Sistemas
            </h2>
          </div>
          <NuxtLink to="/guias" class="text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition-colors flex items-center gap-1 self-start sm:self-auto">
            <span>Ver catálogo completo de guías</span>
            <span>→</span>
          </NuxtLink>
        </div>

        <!-- CONTENEDOR SWIPER GUÍAS -->
        <div v-if="latestGuides.length > 0" class="relative py-4 px-2 sm:px-12">
          <div class="swiper swiper-guides overflow-hidden pb-12">
            <div class="swiper-wrapper items-stretch">

              <div
                v-for="guide in latestGuides"
                :key="guide.id || guide.slug"
                class="swiper-slide h-auto"
              >
                <article class="bg-slate-900/90 rounded-2xl border border-slate-700/80 overflow-hidden shadow-2xl flex flex-col h-full w-full hover:border-emerald-500/50 transition-colors group">
                  <div class="p-5 pb-3">
                    <h3 class="font-heading font-bold text-lg text-white group-hover:text-emerald-400 transition-colors leading-snug line-clamp-2">
                      <NuxtLink :to="`/guia/${guide.slug}`">
                        {{ guide.title }}
                      </NuxtLink>
                    </h3>
                  </div>
                  <div class="px-5 py-2">
                    <div class="relative rounded-xl overflow-hidden aspect-[16/10] bg-slate-950 flex items-center justify-center border border-slate-800">
                      <img
                        :src="getCardImage(guide, '/assets/img/covers/cover_guias.webp')"
                        :alt="guide.image?.alt || guide.title"
                        loading="lazy"
                        class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      >
                      <span class="absolute bottom-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500 text-slate-950 shadow-md">
                        {{ getCardBadge(guide, 'Guía Técnica') }}
                      </span>
                    </div>
                  </div>
                  <div class="p-5 pt-3 flex-1 flex flex-col justify-between">
                    <div>
                      <span class="text-slate-400 text-xs font-mono block mb-2">
                        {{ getCardMetaLine(guide) }}
                      </span>
                      <p class="text-slate-300 text-xs leading-relaxed line-clamp-3">
                        {{ guide.excerpt || guide.seo_description }}
                      </p>
                    </div>
                    <div class="flex items-center justify-between pt-4 mt-4 border-t border-slate-800">
                      <span class="text-slate-400 text-xs flex items-center gap-1 font-mono">
                        <span>👁</span>
                        {{ guide.views_count || 0 }} lecturas
                      </span>
                      <NuxtLink :to="`/guia/${guide.slug}`" class="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors shadow">
                        Leer
                      </NuxtLink>
                    </div>
                  </div>
                </article>
              </div>

            </div>

            <!-- Paginación Swiper -->
            <div class="swiper-pagination swiper-pagination-guides mt-4"></div>
          </div>

          <!-- Botones de Navegación situados fuera del swiper con overflow:hidden -->
          <button type="button" aria-label="Guía anterior" class="swiper-button-prev swiper-button-prev-guides !text-emerald-400 !w-10 !h-10 !bg-slate-900/90 hover:!bg-slate-800 rounded-full border border-slate-700/80 shadow-xl after:!text-sm !left-0 sm:!-left-2 transition-all flex items-center justify-center cursor-pointer"></button>
          <button type="button" aria-label="Guía siguiente" class="swiper-button-next swiper-button-next-guides !text-emerald-400 !w-10 !h-10 !bg-slate-900/90 hover:!bg-slate-800 rounded-full border border-slate-700/80 shadow-xl after:!text-sm !right-0 sm:!-right-2 transition-all flex items-center justify-center cursor-pointer"></button>
        </div>
        <div v-else class="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs font-mono text-slate-400">
          Sincronizando guías publicadas desde la API...
        </div>

      </div>
    </section>

    <!-- 5. SECCIÓN SWIPER: ÚLTIMAS NOTICIAS & ACTUALIDAD -->
    <section v-if="latestNews.length > 0" class="py-14 border-b border-slate-800/80 bg-slate-900/30">
      <div class="max-w-7xl mx-auto px-4 lg:px-8">

        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <div class="text-amber-400 text-xs font-mono uppercase font-bold tracking-wider mb-1">
              Actualidad y Lanzamientos
            </div>
            <h2 class="font-heading text-2xl sm:text-3xl font-black text-white tracking-tight">
              Últimas Noticias de Linux y Software Libre
            </h2>
          </div>
          <a href="https://news.laguialinux.com" class="text-xs font-semibold text-amber-400 hover:text-amber-300 transition-colors flex items-center gap-1 self-start sm:self-auto">
            <span>Abrir portal de noticias completo</span>
            <span>→</span>
          </a>
        </div>

        <!-- CONTENEDOR SWIPER NOTICIAS -->
        <div class="relative py-4 px-2 sm:px-12">
          <div class="swiper swiper-news overflow-hidden pb-12">
            <div class="swiper-wrapper items-stretch">

              <div
                v-for="item in latestNews"
                :key="item.id || item.slug"
                class="swiper-slide h-auto"
              >
                <article class="bg-slate-900/90 rounded-2xl border border-slate-700/80 overflow-hidden shadow-2xl flex flex-col h-full w-full hover:border-amber-500/50 transition-colors group">
                  <div class="p-5 pb-3">
                    <h3 class="font-heading font-bold text-lg text-white group-hover:text-amber-400 transition-colors leading-snug line-clamp-2">
                      <a :href="getNewsItemHref(item)">
                        {{ item.title }}
                      </a>
                    </h3>
                  </div>
                  <div class="px-5 py-2">
                    <div class="relative rounded-xl overflow-hidden aspect-[16/10] bg-slate-950 flex items-center justify-center border border-slate-800">
                      <img
                        :src="getCardImage(item, '/assets/img/covers/hero_news.webp')"
                        :alt="item.image?.alt || item.title"
                        loading="lazy"
                        class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      >
                      <span class="absolute bottom-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500 text-slate-950 shadow-md">
                        {{ getCardBadge(item, 'Actualidad') }}
                      </span>
                    </div>
                  </div>
                  <div class="p-5 pt-3 flex-1 flex flex-col justify-between">
                    <div>
                      <span class="text-slate-400 text-xs font-mono block mb-2">
                        {{ getCardMetaLine(item, true) }}
                      </span>
                      <p class="text-slate-300 text-xs leading-relaxed line-clamp-3">
                        {{ item.excerpt || item.seo_description }}
                      </p>
                    </div>
                    <div class="flex items-center justify-between pt-4 mt-4 border-t border-slate-800">
                      <span class="text-slate-400 text-xs flex items-center gap-1 font-mono">
                        <span>👁</span>
                        {{ item.views_count || 0 }} lecturas
                      </span>
                      <a :href="getNewsItemHref(item)" class="px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-xs transition-colors shadow">
                        Leer
                      </a>
                    </div>
                  </div>
                </article>
              </div>

            </div>

            <!-- Paginación Swiper -->
            <div class="swiper-pagination swiper-pagination-news mt-4"></div>
          </div>

          <!-- Botones de Navegación situados fuera del swiper con overflow:hidden -->
          <button type="button" aria-label="Noticia anterior" class="swiper-button-prev swiper-button-prev-news !text-amber-400 !w-10 !h-10 !bg-slate-900/90 hover:!bg-slate-800 rounded-full border border-slate-700/80 shadow-xl after:!text-sm !left-0 sm:!-left-2 transition-all flex items-center justify-center cursor-pointer"></button>
          <button type="button" aria-label="Noticia siguiente" class="swiper-button-next swiper-button-next-news !text-amber-400 !w-10 !h-10 !bg-slate-900/90 hover:!bg-slate-800 rounded-full border border-slate-700/80 shadow-xl after:!text-sm !right-0 sm:!-right-2 transition-all flex items-center justify-center cursor-pointer"></button>
        </div>

      </div>
    </section>

    <!-- 5. SECCIÓN RESCATADA Y MODERNIZADA: LAS 3 TARJETAS VERTICALES DE PILARES -->
    <section class="py-16 border-b border-slate-800/80 bg-gradient-to-b from-[#080c14] to-slate-950">
      <div class="max-w-7xl mx-auto px-4 lg:px-8">

        <div class="text-center max-w-2xl mx-auto mb-14">
          <h2 class="font-heading font-black text-2xl sm:text-4xl text-white tracking-tight mb-3">
            Nuestros 3 Pilares Fundamentales
          </h2>
          <p class="text-slate-400 text-sm">
            Un proyecto nacido para democratizar el conocimiento de sistemas y software libre con rigor técnico y sin muros de pago.
          </p>
        </div>

        <!-- GRID DE LAS 3 TARJETAS VERTICALES -->
        <div class="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-5xl mx-auto">

          <!-- PILAR 1: LGL (Comunidad / Aprender, Compartir) -->
          <div class="pilar-card rounded-3xl overflow-hidden shadow-2xl flex flex-col border border-slate-700/60 bg-[#1c2433] relative">
            <div class="h-64 sm:h-72 p-6 flex flex-col items-center justify-center relative bg-gradient-to-b from-[#253043] to-[#1c2433]">
              <span class="text-xs font-mono text-emerald-400 uppercase tracking-widest mb-4">Comunidad Técnica</span>
              <img src="/assets/img/soft-skills/logotipo.webp" alt="Aprender, Compartir" class="w-36 h-36 object-contain drop-shadow-2xl">
            </div>

            <div class="relative z-10 -mt-5 self-center">
              <span class="px-6 py-2 rounded-full font-heading font-black text-sm uppercase tracking-wider bg-rose-600 text-white shadow-xl shadow-rose-950/50 border border-rose-400/40 block">
                LGL
              </span>
            </div>

            <div class="p-8 pt-6 flex-1 flex flex-col justify-between bg-black/40 backdrop-blur-sm">
              <div>
                <h3 class="font-heading font-bold text-2xl text-white mb-3 text-center">
                  Aprender, Compartir
                </h3>
                <p class="text-slate-300 text-sm leading-relaxed text-center">
                  Creamos contenido práctico para compartirlo a la vez que aprendemos, con tutoriales probados en entornos reales.
                </p>
              </div>
              <div class="mt-6 text-center">
                <NuxtLink to="/guias" class="inline-block w-full py-2.5 px-4 rounded-xl bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-semibold text-xs transition-all border border-rose-500/30">
                  Explorar Guías
                </NuxtLink>
              </div>
            </div>
          </div>

          <!-- PILAR 2: NOTICIAS (Actualidad y Eventos) -->
          <div class="pilar-card rounded-3xl overflow-hidden shadow-2xl flex flex-col border border-slate-700/60 bg-[#00488f] relative">
            <div class="h-64 sm:h-72 p-6 flex flex-col items-center justify-center relative bg-gradient-to-b from-[#005db5] to-[#00488f]">
              <span class="text-xs font-mono text-cyan-300 uppercase tracking-widest mb-4">Actualidad & Hardware</span>
              <img src="/assets/img/soft-skills/cloud.webp" alt="Actualidad y Eventos" class="w-36 h-36 object-contain drop-shadow-2xl">
            </div>

            <div class="relative z-10 -mt-5 self-center">
              <span class="px-6 py-2 rounded-full font-heading font-black text-sm uppercase tracking-wider bg-rose-600 text-white shadow-xl shadow-rose-950/50 border border-rose-400/40 block">
                Noticias
              </span>
            </div>

            <div class="p-8 pt-6 flex-1 flex flex-col justify-between bg-black/40 backdrop-blur-sm">
              <div>
                <h3 class="font-heading font-bold text-2xl text-white mb-3 text-center">
                  Actualidad y Eventos
                </h3>
                <p class="text-slate-300 text-sm leading-relaxed text-center">
                  Información rigurosa sobre lo que ocurre en el mundo del software libre, ciberseguridad, lanzamientos del kernel y hardware.
                </p>
              </div>
              <div class="mt-6 text-center">
                <a href="https://news.laguialinux.com" class="inline-block w-full py-2.5 px-4 rounded-xl bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-semibold text-xs transition-all border border-rose-500/30">
                  Ver Noticias
                </a>
              </div>
            </div>
          </div>

          <!-- PILAR 3: OPEN SOURCE (Libertad en lo Digital) -->
          <div class="pilar-card rounded-3xl overflow-hidden shadow-2xl flex flex-col border border-slate-700/60 bg-[#a67c10] relative">
            <div class="h-64 sm:h-72 p-6 flex flex-col items-center justify-center relative bg-gradient-to-b from-[#c69214] to-[#a67c10]">
              <span class="text-xs font-mono text-amber-200 uppercase tracking-widest mb-4">Filosofía y Código</span>
              <img src="/assets/img/soft-skills/gnu_linux.webp" alt="Libertad en lo Digital" class="w-36 h-36 object-contain drop-shadow-2xl">
            </div>

            <div class="relative z-10 -mt-5 self-center">
              <span class="px-6 py-2 rounded-full font-heading font-black text-sm uppercase tracking-wider bg-rose-600 text-white shadow-xl shadow-rose-950/50 border border-rose-400/40 block">
                Open Source
              </span>
            </div>

            <div class="p-8 pt-6 flex-1 flex flex-col justify-between bg-black/40 backdrop-blur-sm">
              <div>
                <h3 class="font-heading font-bold text-2xl text-white mb-3 text-center">
                  Libertad en lo Digital
                </h3>
                <p class="text-slate-300 text-sm leading-relaxed text-center">
                  Desarrollo publicando proyectos OSS desde 2001 con software libre, fomentando la soberanía tecnológica y el código abierto.
                </p>
              </div>
              <div class="mt-6 text-center">
                <NuxtLink to="/blog" class="inline-block w-full py-2.5 px-4 rounded-xl bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-semibold text-xs transition-all border border-rose-500/30">
                  Leer Blog del Autor
                </NuxtLink>
              </div>
            </div>
          </div>

        </div>

      </div>
    </section>

    <!-- 6. SECCIÓN RESCATADA Y ENRIQUECIDA: ICONOS SOCIALES EN RELIEVE 3D SQUIRCLE -->
    <section class="py-14 border-b border-slate-800/80 bg-slate-900/40">
      <div class="max-w-7xl mx-auto px-4 lg:px-8 text-center">

        <span class="text-xs font-mono uppercase tracking-widest text-emerald-400 mb-2 block font-semibold">
          Comunidad & Canales Oficiales
        </span>
        <h2 class="font-heading font-black text-2xl sm:text-3xl text-white tracking-tight mb-8">
          Síguenos y Participa en Nuestras Redes
        </h2>

        <!-- FILA DE BOTONES SQUIRCLE CON RELIEVE Y SOMBRAS TÁCTILES -->
        <div class="flex flex-wrap items-center justify-center gap-6 sm:gap-8">

          <!-- YOUTUBE -->
          <a href="https://www.youtube.com/@raupulus" target="_blank" rel="noopener noreferrer" aria-label="Canal de YouTube @raupulus" title="Canal de YouTube @raupulus" class="squircle-social-btn bg-[#dc2626] group">
            <div class="squircle-inner-pill">
              <svg aria-hidden="true" class="w-7 h-7 text-[#dc2626] group-hover:scale-110 transition-transform" fill="currentColor" viewBox="0 0 24 24">
                <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
              </svg>
            </div>
          </a>

          <!-- GITLAB -->
          <a href="https://gitlab.com/raupulus" target="_blank" rel="noopener noreferrer" aria-label="GitLab @raupulus" title="GitLab @raupulus" class="squircle-social-btn bg-[#fc6d26] group">
            <div class="squircle-inner-pill">
              <svg aria-hidden="true" class="w-7 h-7 text-[#fc6d26] group-hover:scale-110 transition-transform" fill="currentColor" viewBox="0 0 24 24">
                <path d="m23.6 9.58-1.02-3.13a1.44 1.44 0 0 0-2.73 0l-1.02 3.13H5.17l-1.02-3.13a1.44 1.44 0 0 0-2.73 0L.4 9.58a1.8 1.8 0 0 0 .65 2.01L12 20.34l10.95-8.75a1.8 1.8 0 0 0 .65-2.01zM12 18.2 2.5 10.63h19L12 18.2z"/>
              </svg>
            </div>
          </a>

          <!-- GITHUB -->
          <a href="https://github.com/raupulus" target="_blank" rel="noopener noreferrer" aria-label="GitHub @raupulus" title="GitHub @raupulus" class="squircle-social-btn bg-[#181d22] group">
            <div class="squircle-inner-pill">
              <svg aria-hidden="true" class="w-7 h-7 text-[#181d22] group-hover:scale-110 transition-transform" fill="currentColor" viewBox="0 0 24 24">
                <path fill-rule="evenodd" clip-rule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/>
              </svg>
            </div>
          </a>

          <!-- TELEGRAM -->
          <a href="https://t.me/raupulus" target="_blank" rel="noopener noreferrer" aria-label="Canal de Telegram @raupulus" title="Canal de Telegram @raupulus" class="squircle-social-btn bg-[#0088cc] group">
            <div class="squircle-inner-pill">
              <svg aria-hidden="true" class="w-7 h-7 text-[#0088cc] group-hover:scale-110 transition-transform" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.74-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z"/>
              </svg>
            </div>
          </a>

          <!-- MASTODON -->
          <a href="https://mastodon.social/@raupulus" target="_blank" rel="noopener noreferrer" aria-label="Mastodon @raupulus" title="Mastodon @raupulus" class="squircle-social-btn bg-[#6364ff] group">
            <div class="squircle-inner-pill">
              <svg aria-hidden="true" class="w-7 h-7 text-[#6364ff] group-hover:scale-110 transition-transform" fill="currentColor" viewBox="0 0 24 24">
                <path d="M23.268 5.313c-.35-2.578-2.617-4.61-5.304-5.004C17.51.244 15.16 0 12.02 0c-3.141 0-5.49.244-5.944.309-2.687.394-4.954 2.426-5.304 5.004C.432 7.822.39 10.59.39 13.313c0 2.723.042 5.491.382 8.001.35 2.578 2.617 4.61 5.304 5.004.454.065 2.803.309 5.944.309 3.14 0 5.49-.244 5.944-.309 2.687-.394 4.954-2.426 5.304-5.004.34-2.51.382-5.278.382-8.001 0-2.723-.042-5.491-.382-8.001zm-5.717 11.233h-2.312v-6.398c0-1.472-.614-2.223-1.84-2.223-1.358 0-2.037.88-2.037 2.628v3.693H9.04V10.55c0-1.748-.679-2.628-2.037-2.628-1.226 0-1.84.751-1.84 2.223v6.398H2.85V10.23c0-1.472.376-2.645 1.13-3.517.753-.872 1.74-1.312 2.96-1.312 1.411 0 2.474.542 3.19 1.626L12 8.784l1.87-1.757c.716-1.084 1.779-1.626 3.19-1.626 1.22 0 2.207.44 2.96 1.312.754.872 1.13 2.045 1.13 3.517v6.316z"/>
              </svg>
            </div>
          </a>

          <!-- X (TWITTER) -->
          <a href="https://x.com/raupulus" target="_blank" rel="noopener noreferrer" aria-label="Cuenta en X @raupulus" title="Cuenta en 𝕏 @raupulus" class="squircle-social-btn bg-black border border-slate-700/60 group">
            <div class="squircle-inner-pill">
              <svg aria-hidden="true" class="w-7 h-7 text-black group-hover:scale-110 transition-transform" fill="currentColor" viewBox="0 0 24 24">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
              </svg>
            </div>
          </a>

        </div>

      </div>
    </section>

    <!-- 7. SECCIÓN SWIPER: ENTRADAS DESTACADAS DEL BLOG -->
    <section v-if="latestBlogPosts.length > 0" class="py-14 border-b border-slate-800/80 bg-slate-900/30">
      <div class="max-w-7xl mx-auto px-4 lg:px-8">

        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <div class="flex items-center gap-2 text-emerald-400 text-xs font-mono uppercase font-bold tracking-wider mb-1">
              <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
              Bitácora Técnica
            </div>
            <h2 class="font-heading text-2xl sm:text-3xl font-black text-white tracking-tight">
              Últimas Entradas en Nuestro Blog
            </h2>
          </div>
          <NuxtLink to="/blog" class="text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition-colors flex items-center gap-1 self-start sm:self-auto">
            <span>Ver todas las entradas del blog</span>
            <span>→</span>
          </NuxtLink>
        </div>

        <!-- CONTENEDOR SWIPER BLOG -->
        <div class="relative py-4 px-2 sm:px-12">
          <div class="swiper swiper-blog overflow-hidden pb-12">
            <div class="swiper-wrapper items-stretch">

              <div
                v-for="post in latestBlogPosts"
                :key="post.id || post.slug"
                class="swiper-slide h-auto"
              >
                <article class="bg-slate-900/90 rounded-2xl border border-slate-700/80 overflow-hidden shadow-2xl flex flex-col h-full w-full hover:border-emerald-500/50 transition-colors group">
                  <div class="p-5 pb-3">
                    <h3 class="font-heading font-bold text-lg text-white group-hover:text-emerald-400 transition-colors leading-snug line-clamp-2">
                      <NuxtLink :to="`/blog/${post.slug}`">
                        {{ post.title }}
                      </NuxtLink>
                    </h3>
                  </div>
                  <div class="px-5 py-2">
                    <div class="relative rounded-xl overflow-hidden aspect-[16/10] bg-slate-950 flex items-center justify-center border border-slate-800">
                      <img
                        :src="getCardImage(post, '/assets/img/covers/cover_blog.webp')"
                        :alt="post.image?.alt || post.title"
                        loading="lazy"
                        class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      >
                      <span class="absolute bottom-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500 text-slate-950 shadow-md">
                        {{ getCardBadge(post, 'Blog') }}
                      </span>
                    </div>
                  </div>
                  <div class="p-5 pt-3 flex-1 flex flex-col justify-between">
                    <div>
                      <span class="text-slate-400 text-xs font-mono block mb-2">
                        {{ getCardMetaLine(post) }}
                      </span>
                      <p class="text-slate-300 text-xs leading-relaxed line-clamp-3">
                        {{ post.excerpt || post.seo_description }}
                      </p>
                    </div>
                    <div class="flex items-center justify-between pt-4 mt-4 border-t border-slate-800">
                      <span class="text-slate-400 text-xs flex items-center gap-1 font-mono">
                        <span>👁</span>
                        {{ post.views_count || 0 }} lecturas
                      </span>
                      <NuxtLink :to="`/blog/${post.slug}`" class="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors shadow">
                        Leer
                      </NuxtLink>
                    </div>
                  </div>
                </article>
              </div>

            </div>

            <!-- Paginación Swiper -->
            <div class="swiper-pagination swiper-pagination-blog mt-4"></div>
          </div>

          <!-- Botones de Navegación situados fuera del swiper con overflow:hidden -->
          <button type="button" aria-label="Entrada anterior" class="swiper-button-prev swiper-button-prev-blog !text-emerald-400 !w-10 !h-10 !bg-slate-900/90 hover:!bg-slate-800 rounded-full border border-slate-700/80 shadow-xl after:!text-sm !left-0 sm:!-left-2 transition-all flex items-center justify-center cursor-pointer"></button>
          <button type="button" aria-label="Entrada siguiente" class="swiper-button-next swiper-button-next-blog !text-emerald-400 !w-10 !h-10 !bg-slate-900/90 hover:!bg-slate-800 rounded-full border border-slate-700/80 shadow-xl after:!text-sm !right-0 sm:!-right-2 transition-all flex items-center justify-center cursor-pointer"></button>
        </div>

      </div>
    </section>
  </div>
</template>
