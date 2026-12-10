// https://nuxt.com/docs/api/configuration/nuxt-config
import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',

  // Modo de desarrollo y devtools
  devtools: { enabled: true },

  // Módulos esenciales: Pinia para estado e Iconos ligeros Iconify
  modules: [
    '@pinia/nuxt',
    '@nuxt/icon',
  ],

  // Cabeceras HTTP de bloqueo de indexación a nivel de servidor (Nitro)
  routeRules: {
    '/**': {
      headers: {
        'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
      },
    },
  },

  // Metaetiquetas globales para evitar indexación en motores de búsqueda
  app: {
    head: {
      meta: [
        { name: 'robots', content: 'noindex, nofollow, noarchive, nosnippet' },
        { name: 'googlebot', content: 'noindex, nofollow, noarchive, nosnippet' },
      ],
    },
  },

  // Tailwind CSS v4 con Vite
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

  // Configuración de TypeScript estricto
  typescript: {
    strict: true,
    typeCheck: false,
  },

  // Configuración multitenant por variables de entorno
  // Permite alternar entre 'laguialinux.com' y 'news.laguialinux.com' cambiando .env
  runtimeConfig: {
    // Claves privadas del servidor
    apiSecret: '',

    // Variables públicas expuestas al cliente
    public: {
      platformSlug: process.env.NUXT_PUBLIC_PLATFORM_SLUG || 'laguialinux',
      platformDomain: process.env.NUXT_PUBLIC_PLATFORM_DOMAIN || 'laguialinux.com',
      platformName: process.env.NUXT_PUBLIC_PLATFORM_NAME || 'La Guía Linux',
      platformTagline: process.env.NUXT_PUBLIC_PLATFORM_TAGLINE || 'Portal de Guías, Tutoriales y Referencia Técnica de GNU/Linux',
      apiBaseUrl: process.env.NUXT_PUBLIC_API_BASE_URL || 'http://localhost:8000/api/v2',
      themeAccent: process.env.NUXT_PUBLIC_THEME_ACCENT || 'emerald',
      featuresTools: process.env.NUXT_PUBLIC_FEATURES_TOOLS !== 'false',
      featuresCveAlerts: process.env.NUXT_PUBLIC_FEATURES_CVE_ALERTS === 'true',
      featuresKernelWatcher: process.env.NUXT_PUBLIC_FEATURES_KERNEL_WATCHER === 'true',
    },
  },

  // Configuración Nitro para generación estática (SSG)
  nitro: {
    prerender: {
      crawlLinks: true,
      failOnError: false,
      routes: [
        '/sitemap.xml',
        '/feed.xml',
        '/robots.txt',
        '/200.html',
        '/404.html',
      ],
    },
  },

  // Configuración del módulo de iconos (bundle local y cliente para SSG sin dependencias externas)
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
