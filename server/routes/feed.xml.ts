// server/routes/feed.xml.ts
import { defineEventHandler, setHeader } from 'h3'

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
  const siteDescription =
    (config.public?.platformTagline as string) ||
    (isNews
      ? 'Actualidad en vivo sobre el Kernel Linux, distribuciones, hardware y seguridad.'
      : 'Guías, tutoriales, chuletas y referencia técnica sobre sistemas GNU/Linux.')

  let items: Array<{
    title: string
    slug: string
    excerpt: string
    publishedAt: string
    category: string
    url: string
  }> = []

  const apiBaseUrl = (
    (config.public.apiBaseUrl as string) || 'http://localhost:8000/api/v2'
  ).replace(/\/+$/, '')
  const apiPlatformSlug =
    ((config.public?.apiPlatformSlug as string) || 'laguialinux').trim() || 'laguialinux'
  const canFallbackNews = isNews && apiPlatformSlug === 'news'
  const typeParam = isNews && apiPlatformSlug !== 'news' ? 'type=news&' : ''

  try {
    let apiRes = await $fetch<{ success?: boolean; data?: any[] }>(
      `${apiBaseUrl}/platforms/${apiPlatformSlug}/contents?${typeParam}per_page=100&sort=-published_at`,
      { timeout: 5000 }
    ).catch(() => null)

    if (canFallbackNews && (!Array.isArray(apiRes?.data) || apiRes.data.length === 0)) {
      apiRes = await $fetch<{ success?: boolean; data?: any[] }>(
        `${apiBaseUrl}/platforms/laguialinux/contents?type=news&per_page=100&sort=-published_at`,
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
            category:
              item.taxonomies?.categories?.[0]?.name ||
              item.type?.name ||
              (isNews ? 'Noticias' : 'Guías'),
            url: `https://${domain}/${prefix}/${item.slug}`,
          }
        })
    }
  } catch {
    // Sin fallback estático falso: si no hay items aún, se emite un canal RSS válido vacío
  }

  const lastBuildDate =
    items.length > 0
      ? new Date(items[0].publishedAt).toUTCString()
      : new Date().toUTCString()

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
    <title><![CDATA[${escapeCdata(siteName)}]]></title>
    <link>https://${domain}</link>
    <description><![CDATA[${escapeCdata(siteDescription)}]]></description>
    <language>es-ES</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    <generator>La Guia Linux Nuxt Engine (GNU AGPLv3)</generator>
    <docs>https://www.rssboard.org/rss-specification</docs>
    <atom:link href="https://${domain}/feed.xml" rel="self" type="application/rss+xml"/>
${xmlItems}
  </channel>
</rss>`

  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=1800, s-maxage=1800')

  return xml
})
