// server/routes/sitemap.xml.ts
import { defineEventHandler, setHeader } from 'h3'

interface SitemapUrl {
  loc: string
  lastmod?: string
  changefreq?: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never'
  priority?: string
  googleNews?: {
    publicationName: string
    publicationDate: string
    title: string
  }
}

function escapeXml(unsafe: string): string {
  return unsafe.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case '<': return '&lt;'
      case '>': return '&gt;'
      case '&': return '&amp;'
      case '\'': return '&apos;'
      case '"': return '&quot;'
      default: return c
    }
  })
}

async function fetchAllContents(apiBaseUrl: string, endpointPath: string): Promise<any[]> {
  const all: any[] = []
  let page = 1
  let lastPage = 1
  const sep = endpointPath.includes('?') ? '&' : '?'

  while (page <= lastPage && page <= 100) {
    const res = await $fetch<{
      success?: boolean
      data?: any[]
      meta?: { last_page?: number }
    }>(`${apiBaseUrl}${endpointPath}${sep}per_page=100&page=${page}`, {
      timeout: 6000,
    }).catch(() => null)

    if (!res?.data || !Array.isArray(res.data) || res.data.length === 0) {
      break
    }

    all.push(...res.data)
    lastPage = Number(res.meta?.last_page || 1)
    page++
  }

  return all
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig()
  const reqHost = (event.node?.req?.headers?.host || '').split(':')[0].toLowerCase()

  let platformSlug = (config.public?.platformSlug as string) || 'laguialinux'
  let isNews = platformSlug === 'news'
  let domain =
    (config.public?.platformDomain as string) ||
    (isNews ? 'news.laguialinux.com' : 'laguialinux.com')

  if (reqHost === 'news.laguialinux.com' || reqHost.startsWith('news.')) {
    platformSlug = 'news'
    isNews = true
    domain = reqHost
  } else if (
    reqHost === 'laguialinux.com' ||
    (reqHost.includes('laguialinux') && !reqHost.includes('news'))
  ) {
    platformSlug = 'laguialinux'
    isNews = false
    domain = reqHost
  }

  // Asegurar coherencia dominio <-> plataforma durante prerender estático
  if (isNews && domain === 'laguialinux.com') {
    domain = 'news.laguialinux.com'
  } else if (!isNews && domain === 'news.laguialinux.com') {
    domain = 'laguialinux.com'
  }

  const baseUrl = `https://${domain}`
  const nowIso = new Date().toISOString().split('T')[0]
  const urlsMap = new Map<string, SitemapUrl>()

  const addUrl = (entry: SitemapUrl) => {
    if (!urlsMap.has(entry.loc)) {
      urlsMap.set(entry.loc, entry)
    }
  }

  // 1. URLs Estáticas Principales del Portal Activo
  addUrl({
    loc: `${baseUrl}/`,
    lastmod: nowIso,
    changefreq: isNews ? 'hourly' : 'daily',
    priority: '1.0',
  })

  if (!isNews) {
    addUrl({
      loc: `${baseUrl}/guias`,
      lastmod: nowIso,
      changefreq: 'daily',
      priority: '0.9',
    })
    addUrl({
      loc: `${baseUrl}/herramientas`,
      lastmod: nowIso,
      changefreq: 'monthly',
      priority: '0.8',
    })
    addUrl({
      loc: `${baseUrl}/blog`,
      lastmod: nowIso,
      changefreq: 'weekly',
      priority: '0.8',
    })
  }

  const staticPages = [
    { path: '/sobre-nosotros', changefreq: 'monthly' as const, priority: '0.5' },
    { path: '/amigos', changefreq: 'monthly' as const, priority: '0.5' },
    { path: '/feeds', changefreq: 'monthly' as const, priority: '0.5' },
    { path: '/contacto', changefreq: 'monthly' as const, priority: '0.5' },
    { path: '/aviso-legal', changefreq: 'yearly' as const, priority: '0.3' },
    { path: '/privacidad', changefreq: 'yearly' as const, priority: '0.3' },
    { path: '/cookies', changefreq: 'yearly' as const, priority: '0.3' },
  ]

  for (const sp of staticPages) {
    addUrl({
      loc: `${baseUrl}${sp.path}`,
      lastmod: nowIso,
      changefreq: sp.changefreq,
      priority: sp.priority,
    })
  }

  // 2. Consulta paginada completa a API V2 (sin truncamiento a 100 ni mocks locales)
  const apiBaseUrl = (
    (config.public.apiBaseUrl as string) || 'http://localhost:8000/api/v2'
  ).replace(/\/+$/, '')
  const apiPlatformSlug =
    ((config.public?.apiPlatformSlug as string) || 'laguialinux').trim() || 'laguialinux'
  const canFallbackNews = isNews && apiPlatformSlug === 'news'
  const taxonomyTypeQuery = isNews && apiPlatformSlug !== 'news' ? '?type=news' : ''
  const contentsEndpoint =
    isNews && apiPlatformSlug !== 'news'
      ? `/platforms/${apiPlatformSlug}/contents?type=news`
      : `/platforms/${apiPlatformSlug}/contents`

  let apiContents: any[] = []
  let apiCategories: any[] = []
  let apiTags: any[] = []

  try {
    const [contentsList, categoriesRes, tagsRes] = await Promise.all([
      fetchAllContents(apiBaseUrl, contentsEndpoint),
      $fetch<{ success?: boolean; data?: any[] }>(
        `${apiBaseUrl}/platforms/${apiPlatformSlug}/categories${taxonomyTypeQuery}`,
        { timeout: 5000 }
      ).catch(() => null),
      $fetch<{ success?: boolean; data?: any[] }>(
        `${apiBaseUrl}/platforms/${apiPlatformSlug}/tags${taxonomyTypeQuery}`,
        { timeout: 5000 }
      ).catch(() => null),
    ])

    apiContents = contentsList
    if (Array.isArray(categoriesRes?.data)) {
      apiCategories = categoriesRes.data
    }
    if (Array.isArray(tagsRes?.data)) {
      apiTags = tagsRes.data
    }

    if (canFallbackNews && apiContents.length === 0) {
      apiContents = await fetchAllContents(
        apiBaseUrl,
        '/platforms/laguialinux/contents?type=news'
      )
    }
    if (canFallbackNews && apiCategories.length === 0) {
      const fallbackCats = await $fetch<{ success?: boolean; data?: any[] }>(
        `${apiBaseUrl}/platforms/laguialinux/categories`,
        { timeout: 5000 }
      ).catch(() => null)
      if (Array.isArray(fallbackCats?.data)) {
        apiCategories = fallbackCats.data
      }
    }
    if (canFallbackNews && apiTags.length === 0 && apiContents.length > 0) {
      const fallbackTags = await $fetch<{ success?: boolean; data?: any[] }>(
        `${apiBaseUrl}/platforms/laguialinux/tags`,
        { timeout: 5000 }
      ).catch(() => null)
      if (Array.isArray(fallbackTags?.data)) {
        apiTags = fallbackTags.data
      }
    }
  } catch {
    // Si la API no responde temporalmente, emitir únicamente las páginas estructurales reales
  }

  // 3. Categorías Raíz Reales (NUNCA emitir /categoria/{subcategoria} independientes)
  for (const cat of apiCategories) {
    if (cat?.slug) {
      addUrl({
        loc: `${baseUrl}/categoria/${cat.slug}`,
        lastmod: nowIso,
        changefreq: isNews ? 'daily' : 'weekly',
        priority: '0.7',
      })
    }
  }

  // 4. Etiquetas Reales con Contenido Publicado
  for (const tag of apiTags) {
    if (tag?.slug && (tag.contents_count === undefined || Number(tag.contents_count) > 0)) {
      addUrl({
        loc: `${baseUrl}/etiqueta/${tag.slug}`,
        lastmod: nowIso,
        changefreq: 'weekly',
        priority: '0.6',
      })
    }
  }

  // 5. Contenidos Publicados (aislamiento canónico estricto entre laguialinux.com y news.laguialinux.com)
  const newsCutoffMs = Date.now() - 48 * 60 * 60 * 1000
  let hasGoogleNewsEntries = false

  for (const item of apiContents) {
    if (!item?.slug) continue
    if (item.visibility && item.visibility.sitemap === false) continue

    const typeSlug = String(item.type?.slug || (isNews ? 'news' : 'guide')).toLowerCase()
    if (isNews && typeSlug !== 'news') continue
    if (!isNews && typeSlug === 'news') continue

    const rawDate = item.updated_at || item.published_at
    const lastMod = typeof rawDate === 'string' && rawDate.includes('T')
      ? rawDate.split('T')[0]
      : nowIso

    const pathPrefix = isNews ? 'noticia' : typeSlug === 'blog' ? 'blog' : 'guia'

    let googleNews: SitemapUrl['googleNews'] | undefined
    if (
      isNews &&
      item.published_at &&
      item.visibility?.sitemap_news !== false
    ) {
      const pubTime = Date.parse(item.published_at)
      if (Number.isFinite(pubTime) && pubTime >= newsCutoffMs) {
        hasGoogleNewsEntries = true
        googleNews = {
          publicationName: 'Noticias La Guía Linux',
          publicationDate: new Date(pubTime).toISOString(),
          title: String(item.title || ''),
        }
      }
    }

    addUrl({
      loc: `${baseUrl}/${pathPrefix}/${item.slug}`,
      lastmod: lastMod,
      changefreq: isNews ? 'daily' : 'weekly',
      priority: isNews ? '0.9' : '0.8',
      googleNews,
    })
  }

  // 6. Construcción del XML Sitemap 0.9 (+ extensión Google News cuando hay noticias < 48h)
  const xmlEntries = Array.from(urlsMap.values())
    .map((u) => {
      const newsXml = u.googleNews
        ? `\n    <news:news>\n      <news:publication>\n        <news:name>${escapeXml(u.googleNews.publicationName)}</news:name>\n        <news:language>es</news:language>\n      </news:publication>\n      <news:publication_date>${escapeXml(u.googleNews.publicationDate)}</news:publication_date>\n      <news:title>${escapeXml(u.googleNews.title)}</news:title>\n    </news:news>`
        : ''
      return `  <url>
    <loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ''}${u.changefreq ? `\n    <changefreq>${u.changefreq}</changefreq>` : ''}${u.priority ? `\n    <priority>${u.priority}</priority>` : ''}${newsXml}
  </url>`
    })
    .join('\n')

  const urlsetAttrs = hasGoogleNewsEntries
    ? 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"'
    : 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'

  const xmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<urlset ${urlsetAttrs}>
${xmlEntries}
</urlset>`

  setHeader(event, 'Content-Type', 'application/xml; charset=utf-8')
  setHeader(event, 'Cache-Control', 'public, max-age=1800, s-maxage=1800')

  return xmlContent
})
