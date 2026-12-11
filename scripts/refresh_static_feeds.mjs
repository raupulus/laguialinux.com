#!/usr/bin/env node
/**
 * scripts/refresh_static_feeds.mjs
 * Regenerador atómico de artefactos SEO y sindicación estática para Nginx (sin servidor Node.js activo).
 *
 * Actualiza directamente en el directorio público servido por Nginx:
 *   - sitemap.xml (paginando el 100% de contenidos publicados en la API V2, categorías raíz, etiquetas y Google News <48h)
 *   - feed.xml (canal RSS 2.0 principal de la plataforma)
 *   - atom.xml (canal Atom 1.0 principal de la plataforma)
 *   - {categoria}/feed.xml (canales RSS 2.0 temáticos por categoría y subcategoría)
 *   - kernel-releases.json (versiones oficiales desde kernel.org para KernelWatcherWidget)
 *
 * Uso:
 *   node scripts/refresh_static_feeds.mjs \
 *     --dir /var/www/public/www.laguialinux.com \
 *     --platform laguialinux \
 *     --domain laguialinux.com \
 *     --api https://api.raupulus.dev/api/v2
 *
 *   node scripts/refresh_static_feeds.mjs \
 *     --dir /var/www/public/www.news.laguialinux.com \
 *     --platform news \
 *     --domain news.laguialinux.com \
 *     --api https://api.raupulus.dev/api/v2
 *
 * Licencia: GNU AGPLv3
 * Autor: Raúl Caro Pastorino (@raupulus · public@raupulus.dev)
 */

import fs from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

function loadDotEnvIfPresent(envPath = path.resolve(process.cwd(), '.env')) {
  if (!existsSync(envPath)) return
  const content = readFileSync(envPath, 'utf8')
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eqIdx = line.indexOf('=')
    if (eqIdx <= 0) continue
    const key = line.slice(0, eqIdx).trim()
    let val = line.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (process.env[key] === undefined) {
      process.env[key] = val
    }
  }
}

function parseCliArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if ((token === '--dir' || token === '--out-dir') && argv[i + 1]) args.dir = argv[++i]
    else if (token === '--platform' && argv[i + 1]) args.platform = argv[++i]
    else if (token === '--api-platform' && argv[i + 1]) args.apiPlatform = argv[++i]
    else if (token === '--domain' && argv[i + 1]) args.domain = argv[++i]
    else if (token === '--api' && argv[i + 1]) args.api = argv[++i]
    else if (token === '--no-kernel') args.noKernel = true
  }
  return args
}

function escapeXml(unsafe = '') {
  return String(unsafe).replace(/[<>&'"]/g, (c) => {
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

function escapeCdata(str = '') {
  return String(str).replace(/]]>/g, ']]]]><![CDATA[>')
}

async function writeAtomic(targetPath, content) {
  const dir = path.dirname(targetPath)
  await fs.mkdir(dir, { recursive: true })
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`
  await fs.writeFile(tmpPath, content, 'utf8')
  await fs.rename(tmpPath, targetPath)
}

async function fetchJsonWithTimeout(url, timeoutMs = 8000, attempt = 0) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'LaGuiaLinux-StaticFeedsCron/2.0 (+https://laguialinux.com)',
      },
    })
    if (res.status === 429 && attempt < 2) {
      const retrySec = Math.min(65, Math.max(2, parseInt(res.headers.get('retry-after') || '10', 10) || 10))
      clearTimeout(timer)
      await new Promise((r) => setTimeout(r, (retrySec + 1) * 1000))
      return await fetchJsonWithTimeout(url, timeoutMs, attempt + 1)
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} on ${url}`)
    }
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

async function fetchAllPaginatedContents(apiBaseUrl, endpointPath) {
  const items = []
  let page = 1
  let lastPage = 1
  const sep = endpointPath.includes('?') ? '&' : '?'

  while (page <= lastPage && page <= 100) {
    const payload = await fetchJsonWithTimeout(
      `${apiBaseUrl}${endpointPath}${sep}per_page=100&page=${page}&sort=-published_at`
    )
    const batch = Array.isArray(payload?.data) ? payload.data : []
    if (batch.length === 0) break
    items.push(...batch)
    lastPage = Number(payload?.meta?.last_page || 1)
    page++
  }

  return items
}

function buildSitemapXml({ baseUrl, isNews, contents, categories, tags }) {
  const nowIso = new Date().toISOString().split('T')[0]
  const urlsMap = new Map()

  const addUrl = (entry) => {
    if (!urlsMap.has(entry.loc)) {
      urlsMap.set(entry.loc, entry)
    }
  }

  addUrl({
    loc: `${baseUrl}/`,
    lastmod: nowIso,
    changefreq: isNews ? 'hourly' : 'daily',
    priority: '1.0',
  })

  if (!isNews) {
    addUrl({ loc: `${baseUrl}/guias`, lastmod: nowIso, changefreq: 'daily', priority: '0.9' })
    addUrl({ loc: `${baseUrl}/herramientas`, lastmod: nowIso, changefreq: 'monthly', priority: '0.8' })
    addUrl({ loc: `${baseUrl}/blog`, lastmod: nowIso, changefreq: 'weekly', priority: '0.8' })
  }

  const sharedPages = [
    { path: '/sobre-nosotros', changefreq: 'monthly', priority: '0.5' },
    { path: '/amigos', changefreq: 'monthly', priority: '0.5' },
    { path: '/feeds', changefreq: 'monthly', priority: '0.5' },
    { path: '/contacto', changefreq: 'monthly', priority: '0.5' },
    { path: '/aviso-legal', changefreq: 'yearly', priority: '0.3' },
    { path: '/privacidad', changefreq: 'yearly', priority: '0.3' },
    { path: '/cookies', changefreq: 'yearly', priority: '0.3' },
  ]

  for (const sp of sharedPages) {
    addUrl({
      loc: `${baseUrl}${sp.path}`,
      lastmod: nowIso,
      changefreq: sp.changefreq,
      priority: sp.priority,
    })
  }

  // Categorías raíz únicamente (las subcategorías usan ?subcategoria= en la categoría raíz)
  for (const cat of categories) {
    if (cat?.slug) {
      addUrl({
        loc: `${baseUrl}/categoria/${cat.slug}`,
        lastmod: nowIso,
        changefreq: isNews ? 'daily' : 'weekly',
        priority: '0.7',
      })
    }
  }

  for (const tag of tags) {
    if (tag?.slug && (tag.contents_count === undefined || Number(tag.contents_count) > 0)) {
      addUrl({
        loc: `${baseUrl}/etiqueta/${tag.slug}`,
        lastmod: nowIso,
        changefreq: 'weekly',
        priority: '0.6',
      })
    }
  }

  const newsCutoffMs = Date.now() - 48 * 60 * 60 * 1000
  let hasGoogleNewsEntries = false

  for (const item of contents) {
    if (!item?.slug) continue
    if (item.visibility && item.visibility.sitemap === false) continue

    const typeSlug = String(item.type?.slug || (isNews ? 'news' : 'guide')).toLowerCase()
    if (isNews && typeSlug !== 'news') continue
    if (!isNews && typeSlug === 'news') continue

    const rawDate = item.updated_at || item.published_at
    const lastmod =
      typeof rawDate === 'string' && rawDate.includes('T') ? rawDate.split('T')[0] : nowIso
    const prefix = isNews ? 'noticia' : typeSlug === 'blog' ? 'blog' : 'guia'

    let googleNews = null
    if (isNews && item.published_at && item.visibility?.sitemap_news !== false) {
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
      loc: `${baseUrl}/${prefix}/${item.slug}`,
      lastmod,
      changefreq: isNews ? 'daily' : 'weekly',
      priority: isNews ? '0.9' : '0.8',
      googleNews,
    })
  }

  const xmlEntries = Array.from(urlsMap.values())
    .map((u) => {
      const newsXml = u.googleNews
        ? `\n    <news:news>\n      <news:publication>\n        <news:name>${escapeXml(u.googleNews.publicationName)}</news:name>\n        <news:language>es</news:language>\n      </news:publication>\n      <news:publication_date>${escapeXml(u.googleNews.publicationDate)}</news:publication_date>\n      <news:title>${escapeXml(u.googleNews.title)}</news:title>\n    </news:news>`
        : ''
      return `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>${newsXml}
  </url>`
    })
    .join('\n')

  const urlsetAttrs = hasGoogleNewsEntries
    ? 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"'
    : 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'

  return {
    count: urlsMap.size,
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<urlset ${urlsetAttrs}>
${xmlEntries}
</urlset>\n`,
  }
}

function buildRssXml({ title, link, selfUrl, description, isNews, domain, items }) {
  const filtered = items
    .filter((item) => {
      if (!item?.slug) return false
      if (item.visibility && item.visibility.rss === false) return false
      const typeSlug = String(item.type?.slug || (isNews ? 'news' : 'guide')).toLowerCase()
      if (isNews && typeSlug !== 'news') return false
      if (!isNews && typeSlug === 'news') return false
      return true
    })
    .slice(0, 25)

  const lastBuildDate =
    filtered.length > 0 && filtered[0].published_at
      ? new Date(filtered[0].published_at).toUTCString()
      : new Date().toUTCString()

  const xmlItems = filtered
    .map((item) => {
      const typeSlug = String(item.type?.slug || '').toLowerCase()
      const prefix = isNews ? 'noticia' : typeSlug === 'blog' ? 'blog' : 'guia'
      const itemUrl = `https://${domain}/${prefix}/${item.slug}`
      const pubDate = item.published_at
        ? new Date(item.published_at).toUTCString()
        : new Date().toUTCString()
      const catLabel =
        item.taxonomies?.categories?.[0]?.name ||
        item.type?.name ||
        (isNews ? 'Noticias' : 'Guías')
      const excerpt = item.excerpt || item.seo_description || ''

      return `    <item>
      <title><![CDATA[${escapeCdata(item.title)}]]></title>
      <link>${escapeXml(itemUrl)}</link>
      <guid isPermaLink="true">${escapeXml(itemUrl)}</guid>
      <pubDate>${pubDate}</pubDate>
      <dc:creator>Raúl Caro Pastorino</dc:creator>
      <category><![CDATA[${escapeCdata(catLabel)}]]></category>
      <description><![CDATA[${escapeCdata(excerpt)}]]></description>
      <content:encoded><![CDATA[${escapeCdata(excerpt)}]]></content:encoded>
    </item>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
     xmlns:atom="http://www.w3.org/2005/Atom"
     xmlns:dc="http://purl.org/dc/elements/1.1/"
     xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title><![CDATA[${escapeCdata(title)}]]></title>
    <link>${escapeXml(link)}</link>
    <description><![CDATA[${escapeCdata(description)}]]></description>
    <language>es-ES</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    <generator>La Guia Linux Static Feeds Sync (GNU AGPLv3)</generator>
    <docs>https://www.rssboard.org/rss-specification</docs>
    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml"/>
${xmlItems}
  </channel>
</rss>\n`
}

function buildAtomXml({ title, baseUrl, selfUrl, description, isNews, domain, items }) {
  const filtered = items
    .filter((item) => {
      if (!item?.slug) return false
      if (item.visibility && item.visibility.rss === false) return false
      const typeSlug = String(item.type?.slug || (isNews ? 'news' : 'guide')).toLowerCase()
      if (isNews && typeSlug !== 'news') return false
      if (!isNews && typeSlug === 'news') return false
      return true
    })
    .slice(0, 25)

  const updatedFeedIso =
    filtered.length > 0 && (filtered[0].updated_at || filtered[0].published_at)
      ? new Date(filtered[0].updated_at || filtered[0].published_at).toISOString()
      : new Date().toISOString()

  const xmlEntries = filtered
    .map((item) => {
      const typeSlug = String(item.type?.slug || '').toLowerCase()
      const prefix = isNews ? 'noticia' : typeSlug === 'blog' ? 'blog' : 'guia'
      const itemUrl = `https://${domain}/${prefix}/${item.slug}`
      const pubIso = item.published_at
        ? new Date(item.published_at).toISOString()
        : new Date().toISOString()
      const updIso = item.updated_at ? new Date(item.updated_at).toISOString() : pubIso
      const catLabel =
        item.taxonomies?.categories?.[0]?.name ||
        item.type?.name ||
        (isNews ? 'Noticias' : 'Guías')
      const excerpt = item.excerpt || item.seo_description || ''

      return `  <entry>
    <title><![CDATA[${escapeCdata(item.title)}]]></title>
    <link href="${escapeXml(itemUrl)}" rel="alternate" type="text/html"/>
    <id>${escapeXml(itemUrl)}</id>
    <published>${pubIso}</published>
    <updated>${updIso}</updated>
    <author>
      <name>Raúl Caro Pastorino</name>
      <uri>https://raupulus.dev</uri>
      <email>public@raupulus.dev</email>
    </author>
    <category term="${escapeXml(catLabel)}"/>
    <summary type="html"><![CDATA[${escapeCdata(excerpt)}]]></summary>
  </entry>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="es">
  <title><![CDATA[${escapeCdata(title)}]]></title>
  <subtitle><![CDATA[${escapeCdata(description)}]]></subtitle>
  <link href="${escapeXml(selfUrl)}" rel="self" type="application/atom+xml"/>
  <link href="${escapeXml(baseUrl)}/" rel="alternate" type="text/html"/>
  <id>${escapeXml(baseUrl)}/</id>
  <updated>${updatedFeedIso}</updated>
  <generator>La Guia Linux Static Feeds Sync (GNU AGPLv3)</generator>
${xmlEntries}
</feed>\n`
}

async function refreshKernelReleasesJson(targetDir) {
  try {
    const raw = await fetchJsonWithTimeout('https://www.kernel.org/releases.json', 6000)
    const releasesList = Array.isArray(raw?.releases) ? raw.releases : []

    const mainline = releasesList.find((r) => r.moniker === 'mainline')?.version || null
    const stable = releasesList.find((r) => r.moniker === 'stable')?.version || null
    const lts = releasesList
      .filter((r) => r.moniker === 'longterm' && !r.iseol && r.version)
      .slice(0, 3)
      .map((r) => r.version)

    if (!mainline && !stable) {
      return false
    }

    const payload = {
      latest_check: new Date().toISOString(),
      mainline,
      stable,
      lts,
    }

    await writeAtomic(
      path.join(targetDir, 'kernel-releases.json'),
      JSON.stringify(payload, null, 2) + '\n'
    )
    return true
  } catch (err) {
    console.warn(`[refresh_static_feeds] Aviso: kernel.org no accesible (${err.message}); se conserva kernel-releases.json actual.`)
    return false
  }
}

async function main() {
  loadDotEnvIfPresent()
  const cli = parseCliArgs(process.argv.slice(2))

  const platformSlug = (
    cli.platform ||
    process.env.NUXT_PUBLIC_PLATFORM_SLUG ||
    'laguialinux'
  ).trim()
  const apiPlatformSlug = (
    cli.apiPlatform ||
    process.env.NUXT_PUBLIC_API_PLATFORM_SLUG ||
    'laguialinux'
  ).trim() || 'laguialinux'
  const isNews = platformSlug === 'news'
  const canFallbackNews = isNews && apiPlatformSlug === 'news'
  const typeParam = isNews && apiPlatformSlug !== 'news' ? 'type=news&' : ''
  const taxonomyTypeQuery = isNews && apiPlatformSlug !== 'news' ? '?type=news' : ''
  const contentsEndpoint =
    isNews && apiPlatformSlug !== 'news'
      ? `/platforms/${apiPlatformSlug}/contents?type=news`
      : `/platforms/${apiPlatformSlug}/contents`
  const domain = (
    cli.domain ||
    process.env.NUXT_PUBLIC_PLATFORM_DOMAIN ||
    (isNews ? 'news.laguialinux.com' : 'laguialinux.com')
  ).trim()
  const apiBaseUrl = (
    cli.api ||
    process.env.NUXT_PUBLIC_API_BASE_URL ||
    'https://api.raupulus.dev/api/v2'
  )
    .trim()
    .replace(/\/+$/, '')
  const targetDir = path.resolve(
    cli.dir || process.env.TARGET_PUBLIC_DIR || path.join(process.cwd(), '.output/public')
  )

  const siteName = isNews ? 'Noticias La Guía Linux' : 'La Guía Linux'
  const siteDescription = isNews
    ? 'Actualidad en vivo sobre el Kernel Linux, distribuciones, hardware y seguridad.'
    : 'Guías, tutoriales, chuletas y referencia técnica sobre sistemas GNU/Linux.'
  const baseUrl = `https://${domain}`

  console.log(`[refresh_static_feeds] Sincronizando ${platformSlug} (API platform: ${apiPlatformSlug}, ${baseUrl}) -> ${targetDir}`)
  console.log(`[refresh_static_feeds] API V2 origen: ${apiBaseUrl}`)

  // Verificar conectividad a la API antes de tocar ficheros existentes
  await fetchJsonWithTimeout(`${apiBaseUrl}/platforms`, 8000)

  let contents = await fetchAllPaginatedContents(
    apiBaseUrl,
    contentsEndpoint
  ).catch(() => [])

  const categoriesPayload = await fetchJsonWithTimeout(
    `${apiBaseUrl}/platforms/${apiPlatformSlug}/categories${taxonomyTypeQuery}`
  ).catch(() => ({ data: [] }))

  const tagsPayload = await fetchJsonWithTimeout(
    `${apiBaseUrl}/platforms/${apiPlatformSlug}/tags${taxonomyTypeQuery}`
  ).catch(() => ({ data: [] }))

  if (canFallbackNews && contents.length === 0) {
    contents = await fetchAllPaginatedContents(
      apiBaseUrl,
      '/platforms/laguialinux/contents?type=news'
    ).catch(() => [])
  }

  let categories = Array.isArray(categoriesPayload?.data) ? categoriesPayload.data : []
  if (canFallbackNews && categories.length === 0) {
    const fallbackCats = await fetchJsonWithTimeout(
      `${apiBaseUrl}/platforms/laguialinux/categories`
    ).catch(() => ({ data: [] }))
    if (Array.isArray(fallbackCats?.data)) {
      categories = fallbackCats.data
    }
  }

  let tags = Array.isArray(tagsPayload?.data) ? tagsPayload.data : []
  if (canFallbackNews && tags.length === 0 && contents.length > 0) {
    const fallbackTags = await fetchJsonWithTimeout(
      `${apiBaseUrl}/platforms/laguialinux/tags`
    ).catch(() => ({ data: [] }))
    if (Array.isArray(fallbackTags?.data)) {
      tags = fallbackTags.data
    }
  }

  // 1. Actualizar sitemap.xml
  const sitemap = buildSitemapXml({
    baseUrl,
    isNews,
    contents,
    categories,
    tags,
  })
  await writeAtomic(path.join(targetDir, 'sitemap.xml'), sitemap.xml)

  // 2. Actualizar feed.xml (RSS 2.0) y atom.xml (Atom 1.0) globales
  const mainFeedXml = buildRssXml({
    title: siteName,
    link: baseUrl,
    selfUrl: `${baseUrl}/feed.xml`,
    description: siteDescription,
    isNews,
    domain,
    items: contents,
  })
  await writeAtomic(path.join(targetDir, 'feed.xml'), mainFeedXml)

  const mainAtomXml = buildAtomXml({
    title: siteName,
    baseUrl,
    selfUrl: `${baseUrl}/atom.xml`,
    description: siteDescription,
    isNews,
    domain,
    items: contents,
  })
  await writeAtomic(path.join(targetDir, 'atom.xml'), mainAtomXml)

  // 3. Actualizar {categoria}/feed.xml para categorías raíz (y subcategorías activas)
  const categoryTargets = []
  for (const cat of categories) {
    if (!cat?.slug) continue
    categoryTargets.push({
      slug: cat.slug,
      rootSlug: cat.slug,
      name: cat.name,
      description: cat.description,
    })
    for (const sub of cat.subcategories || []) {
      if (sub?.slug && Number(sub.contents_count || 0) > 0) {
        categoryTargets.push({
          slug: sub.slug,
          rootSlug: cat.slug,
          name: sub.name,
          description: sub.description,
        })
      }
    }
  }

  let catFeedsCount = 0
  for (const catMeta of categoryTargets) {
    try {
      let catContentsRes = await fetchJsonWithTimeout(
        `${apiBaseUrl}/platforms/${apiPlatformSlug}/contents?${typeParam}category=${encodeURIComponent(catMeta.slug)}&per_page=100&sort=-published_at`
      ).catch(() => null)

      if (canFallbackNews && (!Array.isArray(catContentsRes?.data) || catContentsRes.data.length === 0)) {
        catContentsRes = await fetchJsonWithTimeout(
          `${apiBaseUrl}/platforms/laguialinux/contents?type=news&category=${encodeURIComponent(catMeta.slug)}&per_page=100&sort=-published_at`
        ).catch(() => null)
      }

      const catItems = Array.isArray(catContentsRes?.data) ? catContentsRes.data : []
      const catXml = buildRssXml({
        title: `${catMeta.name} · ${siteName}`,
        link: `${baseUrl}/categoria/${catMeta.rootSlug}`,
        selfUrl: `${baseUrl}/${catMeta.slug}/feed.xml`,
        description:
          catMeta.description || `Canal RSS temático de ${catMeta.name} en ${siteName}.`,
        isNews,
        domain,
        items: catItems,
      })
      await writeAtomic(path.join(targetDir, catMeta.slug, 'feed.xml'), catXml)
      catFeedsCount++
    } catch {
      // Continuar con el resto de categorías si una petición puntual falla
    }
  }

  // 4. Actualizar kernel-releases.json si procede
  let kernelUpdated = false
  if (!cli.noKernel) {
    kernelUpdated = await refreshKernelReleasesJson(targetDir)
  }

  console.log(
    `[refresh_static_feeds] Completado: sitemap.xml (${sitemap.count} URLs), feed.xml, atom.xml, ${catFeedsCount} feeds de categoría, kernel-releases.json (${kernelUpdated ? 'actualizado' : 'sin cambios'}).`
  )
}

main().catch((err) => {
  console.error(`[refresh_static_feeds] Error: ${err?.message || err}`)
  process.exit(1)
})
