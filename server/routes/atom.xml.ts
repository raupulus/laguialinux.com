// server/routes/atom.xml.ts
import { defineEventHandler, setHeader } from 'h3'

function escapeXml(unsafe: string): string {
  return String(unsafe || '').replace(/[<>&'"]/g, (c) => {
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
  return String(s || '').replace(/]]>/g, ']]]]><![CDATA[>')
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
    excerpt: string
    publishedAt: string
    updatedAt: string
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
      { timeout: 6000 }
    ).catch(() => null)

    if (canFallbackNews && (!Array.isArray(apiRes?.data) || apiRes.data.length === 0)) {
      apiRes = await $fetch<{ success?: boolean; data?: any[] }>(
        `${apiBaseUrl}/platforms/laguialinux/contents?type=news&per_page=100&sort=-published_at`,
        { timeout: 6000 }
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
          const pubIso = item.published_at ? new Date(item.published_at).toISOString() : new Date().toISOString()
          const updIso = item.updated_at ? new Date(item.updated_at).toISOString() : pubIso
          return {
            title: item.title,
            excerpt: item.excerpt || item.seo_description || '',
            publishedAt: pubIso,
            updatedAt: updIso,
            category:
              item.taxonomies?.categories?.[0]?.name ||
              item.type?.name ||
              (isNews ? 'Noticias' : 'Guías'),
            url: `https://${domain}/${prefix}/${item.slug}`,
          }
        })
    }
  } catch {
    // Emitir canal Atom 1.0 válido vacío si no hay contenidos disponibles
  }

  const updatedFeedIso =
    items.length > 0 ? items[0].updatedAt : new Date().toISOString()

  const xmlEntries = items
    .map(
      (item) => `  <entry>
    <title><![CDATA[${escapeCdata(item.title)}]]></title>
    <link href="${escapeXml(item.url)}" rel="alternate" type="text/html"/>
    <id>${escapeXml(item.url)}</id>
    <published>${item.publishedAt}</published>
    <updated>${item.updatedAt}</updated>
    <author>
      <name>Raúl Caro Pastorino</name>
      <uri>https://raupulus.dev</uri>
      <email>public@raupulus.dev</email>
    </author>
    <category term="${escapeXml(item.category)}"/>
    <summary type="html"><![CDATA[${escapeCdata(item.excerpt)}]]></summary>
  </entry>`
    )
    .join('\n')

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="es">
  <title><![CDATA[${escapeCdata(siteName)}]]></title>
  <subtitle><![CDATA[${escapeCdata(siteDescription)}]]></subtitle>
  <link href="https://${domain}/atom.xml" rel="self" type="application/atom+xml"/>
  <link href="https://${domain}/" rel="alternate" type="text/html"/>
  <id>https://${domain}/</id>
  <updated>${updatedFeedIso}</updated>
  <generator>La Guia Linux Nuxt Engine (GNU AGPLv3)</generator>
${xmlEntries}
</feed>`

  setHeader(event, 'content-type', 'application/atom+xml; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=1800, s-maxage=1800')

  return xml
})
