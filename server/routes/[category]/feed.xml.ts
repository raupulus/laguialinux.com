// server/routes/[category]/feed.xml.ts
import { defineEventHandler, setHeader, createError } from 'h3'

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

function escapeCdata(s: string): string {
  return (s || '').replace(/]]>/g, ']]]]><![CDATA[>')
}

export default defineEventHandler(async (event) => {
  const categorySlug = event.context.params?.category?.toLowerCase()
  if (!categorySlug) {
    throw createError({ statusCode: 400, statusMessage: 'Category parameter is required' })
  }

  const config = useRuntimeConfig()
  const reqHost = (event.node?.req?.headers?.host || '').split(':')[0].toLowerCase()

  let platformSlug = (config.public?.platformSlug as string) || 'laguialinux'
  let isNews = platformSlug === 'news'
  let domain =
    (config.public?.platformDomain as string) ||
    (isNews ? 'news.laguialinux.com' : 'laguialinux.com')

  if (reqHost.startsWith('news.') || reqHost === 'news.laguialinux.com') {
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

  if (isNews && domain === 'laguialinux.com') {
    domain = 'news.laguialinux.com'
  } else if (!isNews && domain === 'news.laguialinux.com') {
    domain = 'laguialinux.com'
  }

  const siteName =
    (config.public?.platformName as string) ||
    (isNews ? 'Noticias La Guía Linux' : 'La Guía Linux')

  const apiBaseUrl = (
    (config.public.apiBaseUrl as string) || 'http://localhost:8000/api/v2'
  ).replace(/\/+$/, '')
  const apiPlatformSlug =
    ((config.public?.apiPlatformSlug as string) || 'laguialinux').trim() || 'laguialinux'
  const canFallbackNews = isNews && apiPlatformSlug === 'news'
  const typeParam = isNews && apiPlatformSlug !== 'news' ? 'type=news&' : ''
  const taxonomyTypeQuery = isNews && apiPlatformSlug !== 'news' ? '?type=news' : ''

  // 1. Validar categoría contra el árbol real de la API V2 (raíz o subcategoría)
  let categoriesTree: any[] = []
  const catsRes = await $fetch<{ success?: boolean; data?: any[] }>(
    `${apiBaseUrl}/platforms/${apiPlatformSlug}/categories${taxonomyTypeQuery}`,
    { timeout: 5000 }
  ).catch(() => null)

  if (Array.isArray(catsRes?.data) && catsRes.data.length > 0) {
    categoriesTree = catsRes.data
  } else if (canFallbackNews) {
    const fallbackCats = await $fetch<{ success?: boolean; data?: any[] }>(
      `${apiBaseUrl}/platforms/laguialinux/categories`,
      { timeout: 5000 }
    ).catch(() => null)
    if (Array.isArray(fallbackCats?.data)) {
      categoriesTree = fallbackCats.data
    }
  }

  let categoryMeta: { slug: string; name: string; description?: string | null; rootSlug: string } | null = null

  for (const cat of categoriesTree) {
    if (String(cat?.slug || '').toLowerCase() === categorySlug) {
      categoryMeta = {
        slug: cat.slug,
        name: cat.name,
        description: cat.description,
        rootSlug: cat.slug,
      }
      break
    }
    const sub = (cat?.subcategories || []).find(
      (s: any) => String(s?.slug || '').toLowerCase() === categorySlug
    )
    if (sub) {
      categoryMeta = {
        slug: sub.slug,
        name: sub.name,
        description: sub.description,
        rootSlug: cat.slug,
      }
      break
    }
  }

  if (!categoryMeta) {
    throw createError({
      statusCode: 404,
      statusMessage: `Canal RSS no encontrado para la categoría '${categorySlug}'`,
    })
  }

  // 2. Consultar contenidos reales de la categoría
  let items: Array<{
    title: string
    slug: string
    excerpt: string
    publishedAt: string
    category: string
    url: string
  }> = []

  try {
    let apiRes = await $fetch<{ success?: boolean; data?: any[] }>(
      `${apiBaseUrl}/platforms/${apiPlatformSlug}/contents?${typeParam}category=${encodeURIComponent(categorySlug)}&per_page=100&sort=-published_at`,
      { timeout: 5000 }
    ).catch(() => null)

    if (canFallbackNews && (!Array.isArray(apiRes?.data) || apiRes.data.length === 0)) {
      apiRes = await $fetch<{ success?: boolean; data?: any[] }>(
        `${apiBaseUrl}/platforms/laguialinux/contents?type=news&category=${encodeURIComponent(categorySlug)}&per_page=100&sort=-published_at`,
        { timeout: 5000 }
      ).catch(() => null)
    }

    if (Array.isArray(apiRes?.data)) {
      items = apiRes.data
        .filter((item) => {
          if (!item?.slug) return false
          if (item.visibility && item.visibility.rss === false) return false
          const typeSlug = String(item.type?.slug || (isNews ? 'news' : 'guide')).toLowerCase()
          if (isNews && typeSlug !== 'news') return false
          if (!isNews && typeSlug === 'news') return false
          return true
        })
        .slice(0, 25)
        .map((item) => {
          const typeSlug = String(item.type?.slug || '').toLowerCase()
          const prefix = isNews ? 'noticia' : typeSlug === 'blog' ? 'blog' : 'guia'
          return {
            title: item.title,
            slug: item.slug,
            excerpt: item.excerpt || item.seo_description || '',
            publishedAt: item.published_at || new Date().toISOString(),
            category: categoryMeta!.name,
            url: `https://${domain}/${prefix}/${item.slug}`,
          }
        })
    }
  } catch {
    // Emitir canal válido vacío si la API de contenidos falla puntualmente
  }

  const lastBuildDate =
    items.length > 0
      ? new Date(items[0].publishedAt).toUTCString()
      : new Date().toUTCString()

  const channelTitle = `${categoryMeta.name} · ${siteName}`
  const channelDescription =
    categoryMeta.description ||
    `Canal RSS temático de ${categoryMeta.name} en ${siteName}.`

  const xmlItems = items
    .map((item) => {
      const pubDate = new Date(item.publishedAt).toUTCString()
      return `    <item>
      <title><![CDATA[${escapeCdata(item.title)}]]></title>
      <link>${escapeXml(item.url)}</link>
      <guid isPermaLink="true">${escapeXml(item.url)}</guid>
      <pubDate>${pubDate}</pubDate>
      <dc:creator>Raúl Caro Pastorino</dc:creator>
      <category><![CDATA[${escapeCdata(item.category)}]]></category>
      <description><![CDATA[${escapeCdata(item.excerpt)}]]></description>
      <content:encoded><![CDATA[${escapeCdata(item.excerpt)}]]></content:encoded>
    </item>`
    })
    .join('\n')

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
     xmlns:atom="http://www.w3.org/2005/Atom"
     xmlns:dc="http://purl.org/dc/elements/1.1/"
     xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title><![CDATA[${escapeCdata(channelTitle)}]]></title>
    <link>https://${domain}/categoria/${categoryMeta.rootSlug}</link>
    <description><![CDATA[${escapeCdata(channelDescription)}]]></description>
    <language>es-ES</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    <generator>La Guia Linux Nuxt Engine (GNU AGPLv3)</generator>
    <docs>https://www.rssboard.org/rss-specification</docs>
    <atom:link href="https://${domain}/${categorySlug}/feed.xml" rel="self" type="application/rss+xml"/>
${xmlItems}
  </channel>
</rss>`

  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=1800, s-maxage=1800')

  return xml
})
