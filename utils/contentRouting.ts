/**
 * utils/contentRouting.ts
 * Resolución canónica de rutas multi-tenant, dominios y metadatos taxonómicos de API V2.
 * La Guía Linux (laguialinux.com & news.laguialinux.com)
 * Licencia: GNU AGPLv3
 */

export const GUIDES_CANONICAL_DOMAIN = 'laguialinux.com'
export const NEWS_CANONICAL_DOMAIN = 'news.laguialinux.com'

export type ContentKind = 'guide' | 'blog' | 'news' | 'project'

export function resolveContentKind(item: any, defaultPlatformSlug = 'laguialinux'): ContentKind {
  const rawType = String(item?.type?.slug || item?.typeSlug || '').trim().toLowerCase()
  if (rawType === 'news') return 'news'
  if (rawType === 'blog') return 'blog'
  if (rawType === 'project') return 'project'
  if (rawType === 'guide') return 'guide'
  return defaultPlatformSlug === 'news' ? 'news' : 'guide'
}

export function resolveContentPath(item: any, defaultPlatformSlug = 'laguialinux'): string {
  const slug = String(item?.slug || '').trim()
  if (!slug) return '/'
  const kind = resolveContentKind(item, defaultPlatformSlug)
  if (kind === 'news') return `/noticia/${slug}`
  if (kind === 'blog') return `/blog/${slug}`
  return `/guia/${slug}`
}

/**
 * Devuelve la URL canónica absoluta del contenido respetando la separación de portales:
 * - Noticias -> https://news.laguialinux.com/noticia/{slug}
 * - Guías / Blog / Proyectos -> https://laguialinux.com/{guia|blog}/{slug}
 */
export function resolveCanonicalContentUrl(
  item: any,
  options: { guidesDomain?: string; newsDomain?: string; defaultPlatformSlug?: string } = {}
): string {
  const guidesDomain = options.guidesDomain || GUIDES_CANONICAL_DOMAIN
  const newsDomain = options.newsDomain || NEWS_CANONICAL_DOMAIN
  const kind = resolveContentKind(item, options.defaultPlatformSlug || 'laguialinux')
  const path = resolveContentPath(item, options.defaultPlatformSlug || 'laguialinux')
  const targetDomain = kind === 'news' ? newsDomain : guidesDomain
  return `https://${targetDomain}${path}`
}

/**
 * Devuelve una ruta relativa si el contenido pertenece al portal activo,
 * o una URL absoluta hacia el portal hermano si pertenece al otro dominio.
 */
export function resolveContentHref(
  item: any,
  activePlatformSlug = 'laguialinux',
  options: { guidesDomain?: string; newsDomain?: string } = {}
): string {
  const kind = resolveContentKind(item, activePlatformSlug)
  const path = resolveContentPath(item, activePlatformSlug)
  const isActiveNews = activePlatformSlug === 'news'

  if (kind === 'news' && !isActiveNews) {
    return `https://${options.newsDomain || NEWS_CANONICAL_DOMAIN}${path}`
  }
  if (kind !== 'news' && isActiveNews) {
    return `https://${options.guidesDomain || GUIDES_CANONICAL_DOMAIN}${path}`
  }
  return path
}

export function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href)
}

export interface ExtractedTaxonomyItem {
  slug: string
  name: string
  color?: string | null
  icon?: string | null
  parent?: string | null
}

/**
 * Extrae la categoría principal real desde `taxonomies.categories` de la API V2
 */
export function extractPrimaryCategory(item: any): ExtractedTaxonomyItem | null {
  const cats = item?.taxonomies?.categories
  if (Array.isArray(cats) && cats.length > 0) {
    const main = cats.find((c: any) => c?.is_main) || cats[0]
    if (main?.slug && main?.name) {
      return {
        slug: String(main.slug),
        name: String(main.name),
        color: main.color ?? null,
        icon: main.icon ?? null,
      }
    }
  }
  if (item?.category?.slug && item?.category?.name) {
    return {
      slug: String(item.category.slug),
      name: String(item.category.name),
      color: item.category.color ?? null,
      icon: item.category.icon ?? null,
    }
  }
  return null
}

export function extractPrimarySubcategory(item: any): ExtractedTaxonomyItem | null {
  const subs = item?.taxonomies?.subcategories
  if (Array.isArray(subs) && subs.length > 0) {
    const main = subs.find((s: any) => s?.is_main) || subs[0]
    if (main?.slug && main?.name) {
      return {
        slug: String(main.slug),
        name: String(main.name),
        color: main.color ?? null,
        icon: main.icon ?? null,
        parent: main.parent ?? null,
      }
    }
  }
  return null
}

export function extractContentTags(item: any): Array<{ slug: string; name: string }> {
  const tags = item?.taxonomies?.tags
  if (Array.isArray(tags) && tags.length > 0) {
    return tags
      .filter((t: any) => t?.slug || t?.name)
      .map((t: any) => ({
        slug: String(t.slug || t.name).trim(),
        name: String(t.name || t.slug).trim(),
      }))
  }
  return []
}

export function formatFileSize(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function estimateReadingLabel(item: any): string {
  const explicitMinutes = Number(item?.metadata?.reading_time_minutes)
  if (Number.isFinite(explicitMinutes) && explicitMinutes > 0) {
    return `${Math.round(explicitMinutes)} min`
  }
  const pagesCount = Number(item?.pages_count || 1)
  if (pagesCount > 1) {
    return `${pagesCount} pasos`
  }
  const excerptLen = String(item?.excerpt || '').length
  const est = Math.max(2, Math.min(12, Math.ceil((excerptLen || 360) / 180) + 1))
  return `${est} min`
}
