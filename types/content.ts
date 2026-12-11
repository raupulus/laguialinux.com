// Tipos para Contenidos y Páginas (GET /api/v2/platforms/{slug}/contents)

export interface SocialImageResource {
  url: string
  width: number
  height: number
  type: string
  alt: string
  thumbnails?: {
    micro?: string
    small?: string
    medium?: string
    large?: string
  }
}

export interface ContentTypeCompact {
  id: number
  slug: string
  name: string
  plural_name?: string
}

export interface ContentStatusCompact {
  id: number
  slug: string
  name: string
}

export interface ContentVisibility {
  home: boolean
  menu: boolean
  footer: boolean
  sidebar: boolean
  search: boolean
  archive: boolean
  rss: boolean
  sitemap: boolean
  sitemap_news: boolean
}

export interface ContentResource {
  id: number
  title: string
  slug: string
  excerpt: string | null
  type: ContentTypeCompact
  status: ContentStatusCompact
  is_featured: boolean
  image: SocialImageResource | null
  seo_title: string
  seo_description: string
  platform: {
    id: number
    slug: string
    title: string
  }
  visibility: ContentVisibility
  comments?: {
    enabled: boolean
    anonymous: boolean
  }
  copyright_valid: boolean | null
  pages_count: number
  views_count: number
  published_at: string
  created_at: string
  updated_at: string
}

export interface ContentPageSummary {
  id: number
  order: number
  title: string
  slug: string
  format: 'editorjs' | 'markdown' | 'html'
}

export interface ContentPageResource extends ContentPageSummary {
  content_id: number
  source_format: string
  body: string | Record<string, unknown>
  current_page_raw_id?: number | null
  created_at: string
  updated_at: string
}

export interface ContentSeoResource {
  title?: string | null
  canonical_url?: string | null
  description: string | null
  keywords: string | string[] | null
  robots: string | null
  revisit_after?: string | null
  distribution?: string | null
  og_title: string | null
  og_type?: string | null
  twitter_card?: string | null
  twitter_creator?: string | null
  image?: SocialImageResource | string | null
  image_alt?: string | null
}

export interface ContentTaxonomiesResource {
  categories: Array<{
    id: number
    slug: string
    name: string
    color: string | null
    icon: string | null
    is_main: boolean
  }>
  subcategories: Array<{
    id: number
    slug: string
    name: string
    color: string | null
    icon: string | null
    is_main: boolean
    parent: string
  }>
  tags: Array<{
    id: number
    slug: string
    name: string
    color: string | null
  }>
}

export interface ContentFileResource {
  id: number
  name: string
  title?: string | null
  alt?: string | null
  type: string
  is_image: boolean
  size?: number | null
  width?: number | null
  height?: number | null
  url: string
  download_url: string
}

export interface ContentMetadataResource {
  web?: string | null
  youtube_video?: string | null
  youtube_video_id?: string | null
  youtube_channel?: string | null
  github?: string | null
  gitlab?: string | null
  github_repo?: string | null
  telegram_channel?: string | null
  mastodon?: string | null
  twitter?: string | null
  difficulty?: string | null
  reading_time_minutes?: number | null
  prerequisites?: string[] | string | null
  distros_tested?: string[] | string | null
  testedDistros?: string[] | string | null
  sources?: Array<{ title: string; url: string }> | null
  [key: string]: unknown
}

export interface ContentDetailResource extends ContentResource {
  pages: Array<ContentPageSummary & { body?: string | Record<string, unknown> }>
  first_page: ContentPageResource | null
  seo?: ContentSeoResource | null
  metadata?: ContentMetadataResource | null
  taxonomies?: ContentTaxonomiesResource | null
  technologies?: Array<{
    id: number
    slug: string
    name: string
    color: string
    image: string | null
  }>
  files?: ContentFileResource[]
  related?: ContentResource[]
}


export type ContentFormatType = 'editorjs' | 'markdown' | 'html'

export interface GetContentBySlugOptions {
  include?: string
  format?: ContentFormatType
}

export interface GetContentPageOptions {
  format?: ContentFormatType
}
