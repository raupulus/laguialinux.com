// https://nuxt.com/docs/api/configuration/nuxt-config
import tailwindcss from '@tailwindcss/vite'

const seoIndexingEnabled =
  process.env.NUXT_PUBLIC_SEO_INDEXING !== 'false' &&
  process.env.NUXT_PUBLIC_SEO_INDEXING !== '0'

/**
 * Descubre en tiempo de generación estática (pnpm generate) todas las rutas
 * dinámicas publicadas en la API V2 (categorías, etiquetas, feeds granulares,
 * guías multipaso, noticias y entradas de blog) para prerenderizar HTML con SEO completo.
 */
async function discoverApiPrerenderRoutes(routes: Set<string>) {
  const platformSlug = process.env.NUXT_PUBLIC_PLATFORM_SLUG || 'laguialinux'
  const apiPlatformSlug = (process.env.NUXT_PUBLIC_API_PLATFORM_SLUG || 'laguialinux').trim() || 'laguialinux'
  const isNews = platformSlug === 'news'
  const canFallbackNews = isNews && apiPlatformSlug === 'news'
  const apiBaseUrl = (process.env.NUXT_PUBLIC_API_BASE_URL || 'http://localhost:8000/api/v2').replace(/\/+$/, '')

  const fetchJson = async (url: string): Promise<any | null> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
      if (!res.ok) return null
      return await res.json()
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  const taxonomyTypeQuery = isNews && apiPlatformSlug !== 'news' ? '?type=news' : ''

  // 1. Categorías y canales RSS por categoría
  let categoriesRes = await fetchJson(`${apiBaseUrl}/platforms/${apiPlatformSlug}/categories${taxonomyTypeQuery}`)
  if (canFallbackNews && (!Array.isArray(categoriesRes?.data) || categoriesRes.data.length === 0)) {
    categoriesRes = await fetchJson(`${apiBaseUrl}/platforms/laguialinux/categories?type=news`)
  }
  if (Array.isArray(categoriesRes?.data)) {
    for (const cat of categoriesRes.data) {
      if (cat?.slug) {
        routes.add(`/categoria/${cat.slug}`)
        routes.add(`/${cat.slug}/feed.xml`)
      }
      if (Array.isArray(cat?.subcategories)) {
        for (const sub of cat.subcategories) {
          if (sub?.slug && Number(sub.contents_count || 0) > 0) {
            routes.add(`/${sub.slug}/feed.xml`)
          }
        }
      }
    }
  }

  // 2. Todos los contenidos paginados (sin límite de 100)
  const collectPaginatedContents = async (targetSlug: string, extraQuery = ''): Promise<any[]> => {
    const all: any[] = []
    let page = 1
    let lastPage = 1
    while (page <= lastPage && page <= 50) {
      const url = `${apiBaseUrl}/platforms/${targetSlug}/contents?per_page=100&page=${page}${extraQuery}`
      const res = await fetchJson(url)
      if (!res?.success || !Array.isArray(res.data) || res.data.length === 0) break
      all.push(...res.data)
      lastPage = Number(res.meta?.last_page || 1)
      page++
    }
    return all
  }

  const contentsExtraQuery = isNews && apiPlatformSlug !== 'news' ? '&type=news' : ''
  let contents = await collectPaginatedContents(apiPlatformSlug, contentsExtraQuery)
  if (canFallbackNews && contents.length === 0) {
    contents = await collectPaginatedContents('laguialinux', '&type=news')
  }

  // 3. Top etiquetas principales cuando la plataforma tiene contenidos publicados
  if (contents.length > 0) {
    let tagsRes = await fetchJson(`${apiBaseUrl}/platforms/${apiPlatformSlug}/tags${taxonomyTypeQuery}`)
    if (canFallbackNews && (!Array.isArray(tagsRes?.data) || tagsRes.data.length === 0)) {
      tagsRes = await fetchJson(`${apiBaseUrl}/platforms/laguialinux/tags?type=news`)
    }
    if (Array.isArray(tagsRes?.data)) {
      const topTags = [...tagsRes.data]
        .filter((tag: any) => tag?.slug && Number(tag.contents_count || 0) > 0)
        .sort((a: any, b: any) => Number(b.contents_count || 0) - Number(a.contents_count || 0))
        .slice(0, 20)
      for (const tag of topTags) {
        routes.add(`/etiqueta/${tag.slug}`)
      }
    }
  }

  for (const item of contents) {
    if (!item?.slug) continue
    const typeSlug = String(item?.type?.slug || '')

    if (isNews) {
      if (!typeSlug || typeSlug === 'news') {
        routes.add(`/noticia/${item.slug}`)
      }
    } else if (typeSlug === 'blog') {
      routes.add(`/blog/${item.slug}`)
    } else if (typeSlug !== 'news') {
      routes.add(`/guia/${item.slug}`)
      // Si la guía tiene múltiples pasos, descubrir los slugs de sus pasos
      if (Number(item.pages_count || 0) > 1) {
        const det = await fetchJson(`${apiBaseUrl}/platforms/${apiPlatformSlug}/contents/${item.slug}?include=pages`)
        if (Array.isArray(det?.data?.pages)) {
          for (const p of det.data.pages) {
            const stepSegment = p?.slug || (p?.order !== undefined ? String(p.order) : '')
            if (stepSegment) {
              routes.add(`/guia/${item.slug}/${stepSegment}`)
            }
          }
        }
      }
    }
  }
}

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',

  devtools: { enabled: true },

  modules: [
    '@pinia/nuxt',
    '@nuxt/icon',
  ],

  routeRules: seoIndexingEnabled
    ? {}
    : {
        '/**': {
          headers: {
            'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
          },
        },
      },

  app: {
    head: {
      meta: seoIndexingEnabled
        ? []
        : [
            { name: 'robots', content: 'noindex, nofollow, noarchive, nosnippet' },
            { name: 'googlebot', content: 'noindex, nofollow, noarchive, nosnippet' },
          ],
    },
  },

  vite: {
    plugins: [
      tailwindcss(),
    ],
    optimizeDeps: {
      include: [
        'swiper',
        'swiper/modules',
      ],
    },
  },

  css: ['~/assets/css/main.css'],

  typescript: {
    strict: true,
    typeCheck: false,
  },

  runtimeConfig: {
    apiSecret: '',

    public: {
      platformSlug: process.env.NUXT_PUBLIC_PLATFORM_SLUG || 'laguialinux',
      apiPlatformSlug: process.env.NUXT_PUBLIC_API_PLATFORM_SLUG || 'laguialinux',
      platformDomain: process.env.NUXT_PUBLIC_PLATFORM_DOMAIN || 'laguialinux.com',
      platformName: process.env.NUXT_PUBLIC_PLATFORM_NAME || 'La Guía Linux',
      platformTagline: process.env.NUXT_PUBLIC_PLATFORM_TAGLINE || 'Portal de Guías, Tutoriales y Referencia Técnica de GNU/Linux',
      apiBaseUrl: process.env.NUXT_PUBLIC_API_BASE_URL || 'http://localhost:8000/api/v2',
      themeAccent: process.env.NUXT_PUBLIC_THEME_ACCENT || 'emerald',
      seoIndexing: seoIndexingEnabled,
      adsenseClientId: process.env.NUXT_PUBLIC_ADSENSE_CLIENT_ID || '',
      turnstileSiteKey: process.env.NUXT_PUBLIC_TURNSTILE_SITE_KEY || '',
      recaptchaSiteKey: process.env.NUXT_PUBLIC_RECAPTCHA_SITE_KEY || '',
      featuresTools: process.env.NUXT_PUBLIC_FEATURES_TOOLS !== 'false',
      featuresCveAlerts: process.env.NUXT_PUBLIC_FEATURES_CVE_ALERTS === 'true',
      featuresKernelWatcher: process.env.NUXT_PUBLIC_FEATURES_KERNEL_WATCHER === 'true',
    },
  },

  nitro: {
    prerender: {
      concurrency: 4,
      crawlLinks: true,
      failOnError: false,
      routes: [
        '/',
        '/sitemap.xml',
        '/feed.xml',
        '/atom.xml',
        '/robots.txt',
        '/kernel-releases.json',
        '/200.html',
        '/404.html',
      ],
    },
    hooks: {
      async 'prerender:routes'(routes: Set<string>) {
        await discoverApiPrerenderRoutes(routes)
      },
    },
  },

  icon: {
    serverBundle: 'local',
    clientBundle: {
      scan: true,
      icons: [
        'lucide:server',
        'lucide:database',
        'lucide:layout-grid',
        'lucide:zap',
        'lucide:globe',
        'lucide:shield-check',
        'lucide:shield-alert',
        'lucide:shield',
        'lucide:box',
        'lucide:terminal',
        'lucide:cpu',
        'lucide:hard-drive',
        'lucide:network',
        'lucide:layers',
        'lucide:users',
        'lucide:folder',
        'lucide:package',
        'lucide:disc',
        'lucide:wrench',
        'lucide:refresh-cw',
        'lucide:shuffle',
        'lucide:sparkles',
        'lucide:sliders',
        'lucide:activity',
        'lucide:lock',
        'lucide:search',
        'lucide:trash-2',
        'lucide:fast-forward',
        'lucide:cloud',
        'lucide:code-2',
        'lucide:settings',
        'lucide:newspaper',
        'lucide:book-open',
        'lucide:monitor',
        'lucide:rocket',
        'lucide:flame',
        'lucide:file-text',
        'lucide:archive',
      ],
    },
  },
})
