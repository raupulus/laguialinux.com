/**
 * useSeoEngine.ts - Universal SEO & Structured JSON-LD Engine for Nuxt 4
 *
 * Módulo MOD-08: SEO, Schema JSON-LD & Granular RSS Feeds
 * Licencia de código: GNU AGPLv3
 *
 * Misión:
 * 1. Envolver useHead y useSeoMeta proporcionando metadatos dinámicos uniformes desde la API V2.
 * 2. Gestionar títulos con marca de plataforma ({title} · {platformName}).
 * 3. Inyectar URL canónica estricta respetando dominios multi-tenant (laguialinux.com vs news.laguialinux.com).
 * 4. Generar etiquetas OpenGraph y Twitter Cards completas con imágenes WebP verificadas en disco o API.
 * 5. Inyectar marcado enriquecido Schema.org JSON-LD validable (WebSite, TechArticle, NewsArticle, Organization, BreadcrumbList).
 * 6. Controlar indexación SEO mediante NUXT_PUBLIC_SEO_INDEXING + directivas por contenido (seo.robots / noindex).
 * 7. Autodescubrimiento RSS global (/feed.xml) y granular por categoría (/{category}/feed.xml).
 * 8. Cumplimiento estricto de privacidad: uso exclusivo de public@raupulus.dev (autor) y public@laguialinux.com (plataforma).
 */

import { computed } from 'vue'
import { useRoute } from '#app'

export interface BreadcrumbItem {
  name: string
  url: string
}

export interface TechArticleMeta {
  difficulty?: 'Beginner' | 'Intermediate' | 'Advanced' | 'Principiante' | 'Intermedio' | 'Avanzado' | string
  prerequisites?: string[] | string
  testedDistros?: string[] | string
  readingTimeMinutes?: number
}

export interface RssAlternateLink {
  title: string
  href: string
}

export interface SeoEngineOptions {
  title?: string | null
  ogTitle?: string | null
  description?: string | null
  keywords?: string | string[] | null
  canonicalUrl?: string | null
  imageUrl?: string | { url?: string | null; alt?: string | null } | null
  imageAlt?: string | null
  type?: 'website' | 'article'
  publishedAt?: string | null
  modifiedAt?: string | null
  schemaType?: 'WebSite' | 'TechArticle' | 'NewsArticle' | 'Organization' | 'BreadcrumbList' | 'WebPage' | 'None'
  breadcrumbs?: BreadcrumbItem[]
  techMeta?: TechArticleMeta
  noindex?: boolean
  robotsDirective?: string | null
  twitterCreator?: string | null
  rssAlternateLinks?: RssAlternateLink[]
}

const asCleanString = (val: unknown): string => {
  return typeof val === 'string' ? val.trim() : ''
}

/**
 * Serializa JSON-LD escapando `<` como `\u003c` para impedir ruptura de etiqueta `</script>` en SSR.
 */
const serializeJsonLd = (payload: Record<string, unknown>): string => {
  return JSON.stringify(payload).replace(/</g, '\\u003c')
}

const extractImageUrl = (val: unknown): string => {
  if (typeof val === 'string') return val.trim()
  if (val && typeof val === 'object' && typeof (val as { url?: unknown }).url === 'string') {
    return (val as { url: string }).url.trim()
  }
  return ''
}

const extractImageAlt = (val: unknown): string => {
  if (val && typeof val === 'object' && typeof (val as { alt?: unknown }).alt === 'string') {
    return (val as { alt: string }).alt.trim()
  }
  return ''
}

const normalizeKeywords = (val: unknown): string | undefined => {
  if (Array.isArray(val)) {
    const joined = val
      .map((item) => {
        if (typeof item === 'string') return item.trim()
        if (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') {
          return (item as { name: string }).name.trim()
        }
        return ''
      })
      .filter(Boolean)
      .join(', ')
    return joined || undefined
  }
  const clean = asCleanString(val)
  return clean || undefined
}

export const useSeoEngine = (options: SeoEngineOptions | (() => SeoEngineOptions)) => {
  const { platform, isNews } = usePlatform()
  const route = useRoute()

  const resolved = computed(() => {
    return typeof options === 'function' ? options() : options
  })

  const fullTitle = computed(() => {
    const rawTitle = asCleanString(resolved.value.title)
    if (!rawTitle) {
      return `${platform.value.name} — ${platform.value.tagline}`
    }
    if (rawTitle.includes(platform.value.name)) {
      return rawTitle
    }
    return `${rawTitle} · ${platform.value.name}`
  })

  const ogTitle = computed(() => {
    const customOg = asCleanString(resolved.value.ogTitle)
    return customOg || fullTitle.value
  })

  const description = computed(() => {
    return asCleanString(resolved.value.description) || platform.value.tagline
  })

  const canonicalUrl = computed(() => {
    const customCanonical = asCleanString(resolved.value.canonicalUrl)
    if (customCanonical) {
      return customCanonical
    }
    const cleanPath = route.path === '/' ? '/' : route.path.replace(/\/+$/, '')
    return `https://${platform.value.domain}${cleanPath}`
  })

  const ogImage = computed(() => {
    const rawImage = extractImageUrl(resolved.value.imageUrl)
    if (rawImage) {
      if (rawImage.startsWith('http://') || rawImage.startsWith('https://')) {
        return rawImage
      }
      const normalized = rawImage.startsWith('/') ? rawImage : `/${rawImage}`
      return `https://${platform.value.domain}${normalized}`
    }
    const defaultCover = isNews.value
      ? '/assets/img/covers/hero_news.webp'
      : '/assets/img/covers/cover_guias.webp'
    return `https://${platform.value.domain}${defaultCover}`
  })

  const ogImageAlt = computed(() => {
    return (
      asCleanString(resolved.value.imageAlt) ||
      extractImageAlt(resolved.value.imageUrl) ||
      asCleanString(resolved.value.title) ||
      platform.value.name
    )
  })

  const robotsContent = computed(() => {
    if (!platform.value.seoIndexing) {
      return 'noindex, nofollow, noarchive, nosnippet'
    }
    if (resolved.value.noindex) {
      return 'noindex, nofollow'
    }
    const customRobots = asCleanString(resolved.value.robotsDirective)
    if (customRobots) {
      return customRobots
    }
    return 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
  })

  const twitterCreatorHandle = computed(() => {
    const raw = asCleanString(resolved.value.twitterCreator)
    if (!raw) return '@raupulus'
    return raw.startsWith('@') ? raw : `@${raw}`
  })

  const normalizedKeywords = computed(() => normalizeKeywords(resolved.value.keywords))

  useSeoMeta({
    title: () => fullTitle.value,
    description: () => description.value,
    keywords: () => normalizedKeywords.value,
    // Open Graph
    ogTitle: () => ogTitle.value,
    ogDescription: () => description.value,
    ogImage: () => ogImage.value,
    ogImageUrl: () => ogImage.value,
    ogImageAlt: () => ogImageAlt.value,
    ogUrl: () => canonicalUrl.value,
    ogType: () =>
      resolved.value.type ||
      (resolved.value.schemaType === 'TechArticle' || resolved.value.schemaType === 'NewsArticle'
        ? 'article'
        : 'website'),
    ogSiteName: () => platform.value.name,
    ogLocale: () => 'es_ES',
    articlePublishedTime: () => asCleanString(resolved.value.publishedAt) || undefined,
    articleModifiedTime: () =>
      asCleanString(resolved.value.modifiedAt) || asCleanString(resolved.value.publishedAt) || undefined,
    // Twitter Cards
    twitterCard: () => 'summary_large_image',
    twitterSite: () => '@raupulus',
    twitterCreator: () => twitterCreatorHandle.value,
    twitterTitle: () => ogTitle.value,
    twitterDescription: () => description.value,
    twitterImage: () => ogImage.value,
    twitterImageAlt: () => ogImageAlt.value,
    // Directivas Robots dinámicas
    robots: () => robotsContent.value,
    googlebot: () => robotsContent.value,
  })

  const jsonLdScripts = computed(() => {
    const scripts: Array<{ type: string; innerHTML: string }> = []
    const current = resolved.value
    const domain = platform.value.domain
    const baseUrl = `https://${domain}`
    // Isotipo oficial real verificado en public/assets/img/
    const logoUrl = `${baseUrl}/assets/img/${isNews.value ? 'news_badge_2048.webp' : 'laguialinux_badge_2048.webp'}`

    const authorEntity = {
      '@type': 'Person',
      name: 'Raúl Caro Pastorino',
      alternateName: 'raupulus',
      url: 'https://raupulus.dev',
      email: 'public@raupulus.dev',
      sameAs: [
        'https://x.com/raupulus',
        'https://github.com/raupulus',
        'https://gitlab.com/raupulus',
      ],
    }

    const publisherEntity = {
      '@type': 'Organization',
      name: platform.value.name,
      url: baseUrl,
      logo: {
        '@type': 'ImageObject',
        url: logoUrl,
        width: 2048,
        height: 2048,
      },
    }

    if (current.schemaType === 'WebSite') {
      scripts.push({
        type: 'application/ld+json',
        innerHTML: serializeJsonLd({
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: platform.value.name,
          alternateName: isNews.value ? 'Noticias La Guía Linux' : 'La Guía Linux',
          url: baseUrl,
          description: platform.value.tagline,
          inLanguage: 'es',
          publisher: publisherEntity,
          potentialAction: {
            '@type': 'SearchAction',
            target: {
              '@type': 'EntryPoint',
              urlTemplate: `${baseUrl}/buscar?q={search_term_string}`,
            },
            'query-input': 'required name=search_term_string',
          },
        }),
      })
    }

    if (current.schemaType === 'TechArticle') {
      const prerequisitesText = Array.isArray(current.techMeta?.prerequisites)
        ? current.techMeta?.prerequisites.filter(Boolean).join(', ')
        : current.techMeta?.prerequisites

      const distrosText = Array.isArray(current.techMeta?.testedDistros)
        ? current.techMeta?.testedDistros.filter(Boolean).join(', ')
        : current.techMeta?.testedDistros

      scripts.push({
        type: 'application/ld+json',
        innerHTML: serializeJsonLd({
          '@context': 'https://schema.org',
          '@type': 'TechArticle',
          headline: asCleanString(current.title) || platform.value.name,
          description: description.value,
          image: ogImage.value,
          datePublished: asCleanString(current.publishedAt) || undefined,
          dateModified: asCleanString(current.modifiedAt) || asCleanString(current.publishedAt) || undefined,
          mainEntityOfPage: canonicalUrl.value,
          inLanguage: 'es',
          keywords: normalizedKeywords.value,
          author: authorEntity,
          publisher: publisherEntity,
          proficiencyLevel: current.techMeta?.difficulty || 'Intermediate',
          dependencies: prerequisitesText || undefined,
          operatingSystem: distrosText || 'GNU/Linux',
        }),
      })
    }

    if (current.schemaType === 'NewsArticle') {
      scripts.push({
        type: 'application/ld+json',
        innerHTML: serializeJsonLd({
          '@context': 'https://schema.org',
          '@type': 'NewsArticle',
          headline: asCleanString(current.title) || platform.value.name,
          description: description.value,
          image: ogImage.value,
          datePublished: asCleanString(current.publishedAt) || undefined,
          dateModified: asCleanString(current.modifiedAt) || asCleanString(current.publishedAt) || undefined,
          mainEntityOfPage: canonicalUrl.value,
          inLanguage: 'es',
          keywords: normalizedKeywords.value,
          author: authorEntity,
          publisher: publisherEntity,
        }),
      })
    }

    if (current.schemaType === 'Organization') {
      scripts.push({
        type: 'application/ld+json',
        innerHTML: serializeJsonLd({
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: platform.value.name,
          url: baseUrl,
          logo: logoUrl,
          description: platform.value.tagline,
          founder: authorEntity,
          contactPoint: {
            '@type': 'ContactPoint',
            contactType: 'customer support',
            email: 'public@laguialinux.com',
            availableLanguage: ['es'],
          },
        }),
      })
    }

    if (current.schemaType === 'WebPage') {
      scripts.push({
        type: 'application/ld+json',
        innerHTML: serializeJsonLd({
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: fullTitle.value,
          description: description.value,
          url: canonicalUrl.value,
          inLanguage: 'es',
          publisher: publisherEntity,
        }),
      })
    }

    if (current.breadcrumbs && current.breadcrumbs.length > 0) {
      scripts.push({
        type: 'application/ld+json',
        innerHTML: serializeJsonLd({
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: current.breadcrumbs.map((b, idx) => {
            const rawUrl = asCleanString(b?.url) || '/'
            return {
              '@type': 'ListItem',
              position: idx + 1,
              name: asCleanString(b?.name) || platform.value.name,
              item: rawUrl.startsWith('http') ? rawUrl : `${baseUrl}${rawUrl}`,
            }
          }),
        }),
      })
    }

    return scripts
  })

  const headLinks = computed(() => {
    const domain = platform.value.domain
    const baseUrl = `https://${domain}`
    const links: Array<{ rel: string; href: string; type?: string; title?: string }> = [
      { rel: 'canonical', href: canonicalUrl.value },
      {
        rel: 'alternate',
        type: 'application/rss+xml',
        title: `RSS Principal · ${platform.value.name}`,
        href: `${baseUrl}/feed.xml`,
      },
      {
        rel: 'alternate',
        type: 'application/atom+xml',
        title: `Atom 1.0 · ${platform.value.name}`,
        href: `${baseUrl}/atom.xml`,
      },
    ]

    if (resolved.value.rssAlternateLinks && resolved.value.rssAlternateLinks.length > 0) {
      for (const feed of resolved.value.rssAlternateLinks) {
        const rawHref = asCleanString(feed?.href)
        if (!rawHref) continue
        const href = rawHref.startsWith('http') ? rawHref : `${baseUrl}${rawHref}`
        if (!links.some((l) => l.href === href)) {
          links.push({
            rel: 'alternate',
            type: 'application/rss+xml',
            title: asCleanString(feed?.title) || platform.value.name,
            href,
          })
        }
      }
    }

    return links
  })

  useHead({
    title: () => fullTitle.value,
    link: () => headLinks.value,
    script: () => jsonLdScripts.value,
  })

  return {
    fullTitle,
    description,
    canonicalUrl,
    ogImage,
    robotsContent,
  }
}
