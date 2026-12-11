import type {
  ApiClientRequestOptions,
  ApiPaginatedResponse,
  ApiResponse,
  CategoryResource,
  CollectionQueryParams,
  ContactMessagePayload,
  ContentDetailResource,
  ContentHighlightsData,
  ContentPageResource,
  ContentResource,
  ETagCacheEntry,
  GetContentBySlugOptions,
  GetContentPageOptions,
  HighlightsQueryParams,
  NewsletterSubscriptionPayload,
  NormalizedApiError,
  PlatformResource,
  TagResource,
} from '~/types'

const DEFAULT_TTL_MS = 60_000 // 60s TTL
const PRERENDER_CACHE_TTL_MS = 180_000 // 3 min durante `pnpm generate`
const STORAGE_PREFIX = 'lgl_etag_'

// Caché compartida en memoria de proceso para deduplicar peticiones idénticas durante `pnpm generate`
const serverProcessGetCache = new Map<string, { body: ApiResponse<any>; expiresAt: number }>()
const inflightGetRequests = new Map<string, Promise<ApiResponse<any>>>()

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Clase de Error de API tipada y compatible con Error estándar
 */
export class ApiError extends Error implements NormalizedApiError {
  status: number
  errors: Record<string, string[]>
  isNetworkError: boolean
  isRateLimited: boolean
  retryAfterSeconds?: number
  raw?: any

  constructor(payload: NormalizedApiError) {
    super(payload.message)
    this.name = 'NormalizedApiError'
    this.status = payload.status
    this.errors = payload.errors
    this.isNetworkError = payload.isNetworkError
    this.isRateLimited = payload.isRateLimited
    this.retryAfterSeconds = payload.retryAfterSeconds
    this.raw = payload.raw
    Object.setPrototypeOf(this, ApiError.prototype)
  }
}

/**
 * Parsea el valor de la cabecera Retry-After (segundos enteros o HTTP-Date)
 */
export function parseRetryAfter(headerValue: string | null | undefined): number | undefined {
  if (!headerValue) return undefined
  const seconds = parseInt(headerValue, 10)
  if (!isNaN(seconds) && seconds >= 0) {
    return seconds
  }
  const targetDate = Date.parse(headerValue)
  if (!isNaN(targetDate)) {
    const diffSeconds = Math.ceil((targetDate - Date.now()) / 1000)
    return diffSeconds > 0 ? diffSeconds : 0
  }
  return undefined
}

/**
 * Normaliza cualquier excepción o fallo HTTP en NormalizedApiError
 */
export function normalizeError(err: any): ApiError {
  if (err instanceof ApiError) return err
  if (err && typeof err === 'object' && err.isNetworkError !== undefined && err.status !== undefined) {
    return new ApiError(err)
  }

  const status = Number(err.statusCode || err.status || err.response?.status || 0)
  const isNetwork = !status ||
    err.message?.includes('fetch failed') ||
    err.message?.includes('NetworkError') ||
    err.message?.includes('Failed to fetch') ||
    (err.name === 'FetchError' && !status) ||
    err.code === 'ENOTFOUND' ||
    err.code === 'ECONNREFUSED'

  const responseData = err.data || err.response?._data || {}
  const rawHeaders = err.response?.headers || err.headers
  const retryHeader = typeof rawHeaders?.get === 'function'
    ? rawHeaders.get('retry-after')
    : rawHeaders?.['retry-after']

  const retryAfterSeconds = parseRetryAfter(retryHeader)
  const isRateLimited = status === 429

  const errors: Record<string, string[]> = {}
  if (responseData.errors && typeof responseData.errors === 'object') {
    for (const [key, val] of Object.entries(responseData.errors)) {
      if (Array.isArray(val)) {
        errors[key] = val.map(String)
      } else if (typeof val === 'string') {
        errors[key] = [val]
      }
    }
  }

  let message = responseData.message || ''
  if (!message) {
    if (isNetwork) {
      message = 'No se pudo conectar con el servidor. Revisa tu conexión a internet.'
    } else if (isRateLimited) {
      message = 'Demasiadas peticiones. Por favor, inténtelo de nuevo más tarde.'
    } else if (status === 404) {
      message = 'Recurso no encontrado.'
    } else if (status === 422) {
      message = 'Los datos proporcionados no son válidos.'
    } else if (status >= 500) {
      message = 'Error interno del servidor.'
    } else {
      message = err.message || 'Error de comunicación con la API.'
    }
  }

  return new ApiError({
    status: isNetwork ? 0 : status,
    message,
    errors,
    isNetworkError: isNetwork,
    isRateLimited,
    retryAfterSeconds,
    raw: err,
  })
}

/**
 * Genera una clave de caché canónica ordenando parámetros alfabéticamente
 */
export function buildCacheKey(method: string, url: string, params?: Record<string, any>): string {
  const cleanMethod = (method || 'GET').toUpperCase()
  if (!params || Object.keys(params).length === 0) {
    return `${cleanMethod}:${url}`
  }
  const searchParams = new URLSearchParams()
  const sortedKeys = Object.keys(params).sort()
  for (const key of sortedKeys) {
    const val = params[key]
    if (val !== undefined && val !== null && val !== '') {
      if (Array.isArray(val)) {
        val.forEach(item => searchParams.append(key, String(item)))
      } else {
        searchParams.append(key, String(val))
      }
    }
  }
  const queryString = searchParams.toString()
  return queryString ? `${cleanMethod}:${url}?${queryString}` : `${cleanMethod}:${url}`
}

/**
 * Lectura segura de sessionStorage en cliente
 */
function readSessionStorage<T>(key: string): ETagCacheEntry<T> | null {
  if (!import.meta.client) return null
  try {
    const item = sessionStorage.getItem(STORAGE_PREFIX + key)
    if (!item) return null
    const parsed = JSON.parse(item) as ETagCacheEntry<T>
    if (!parsed || typeof parsed !== 'object' || !parsed.etag) {
      sessionStorage.removeItem(STORAGE_PREFIX + key)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

/**
 * Escritura segura en sessionStorage con protección QuotaExceededError
 */
function writeSessionStorage<T>(key: string, entry: ETagCacheEntry<T>): void {
  if (!import.meta.client) return
  const fullKey = STORAGE_PREFIX + key
  const serialized = JSON.stringify(entry)

  try {
    sessionStorage.setItem(fullKey, serialized)
  } catch (err: any) {
    const isQuotaError =
      err?.name === 'QuotaExceededError' ||
      err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err?.code === 22 ||
      err?.code === 1014

    if (isQuotaError) {
      try {
        const entries: { k: string; timestamp: number }[] = []
        for (let i = 0; i < sessionStorage.length; i++) {
          const k = sessionStorage.key(i)
          if (k && k.startsWith(STORAGE_PREFIX)) {
            try {
              const val = sessionStorage.getItem(k)
              const p = val ? JSON.parse(val) : null
              entries.push({ k, timestamp: p?.timestamp || 0 })
            } catch {
              entries.push({ k, timestamp: 0 })
            }
          }
        }

        entries.sort((a, b) => a.timestamp - b.timestamp)
        const toDeleteCount = Math.max(1, Math.ceil(entries.length / 2))
        for (let i = 0; i < toDeleteCount && i < entries.length; i++) {
          sessionStorage.removeItem(entries[i].k)
        }

        sessionStorage.setItem(fullKey, serialized)
      } catch {
        console.warn(`[useApiClient] sessionStorage quota exceeded. Persisting in memory cache only.`)
      }
    }
  }
}

/**
 * Cliente HTTP completo para la API REST V2 de La Guía Linux
 * Cumple MOD-00 con motor ETag 304 SWR, tipado estricto y multi-tenant automático
 */
export const useApiClient = () => {
  const { platform } = usePlatform()
  const baseUrl = computed(() => platform.value.apiBaseUrl || 'http://localhost:8000/api/v2')
  const platformSlug = computed(() => platform.value.slug)
  const apiPlatformSlug = computed(() => platform.value.apiPlatformSlug || platform.value.slug)

  // Memoria reactiva aislada para SSR y sincronizada con el cliente
  const memoryCache = useState<Record<string, ETagCacheEntry<any>>>('lgl_api_etag_cache', () => ({}))
  const platformIdCache = useState<Record<string, number>>('lgl_api_platform_ids', () => ({}))

  const getCacheEntry = <T>(key: string): ETagCacheEntry<T> | null => {
    if (memoryCache.value[key]) {
      return memoryCache.value[key] as ETagCacheEntry<T>
    }
    const fromStorage = readSessionStorage<T>(key)
    if (fromStorage) {
      memoryCache.value[key] = fromStorage
      return fromStorage
    }
    return null
  }

  const setCacheEntry = <T>(key: string, entry: ETagCacheEntry<T>): void => {
    memoryCache.value[key] = entry
    writeSessionStorage(key, entry)
  }

  /**
   * Petición HTTP base con soporte para ETag, 304, envelope unpacking y errores
   */
  const request = async <T = any>(
    endpoint: string,
    options: ApiClientRequestOptions = {}
  ): Promise<ApiResponse<T>> => {
    const method = (options.method || 'GET').toUpperCase() as ApiClientRequestOptions['method']
    const isGet = method === 'GET'
    const fullUrl = endpoint.startsWith('http')
      ? endpoint
      : `${baseUrl.value}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`

    const query = options.query || options.params
    const cacheKey = buildCacheKey(method || 'GET', fullUrl, query)
    const ttl = options.cacheTtlMs !== undefined ? options.cacheTtlMs : DEFAULT_TTL_MS

    // En SSR / prerender (`pnpm generate`), reutilizar respuestas GET idénticas en memoria de proceso
    if (import.meta.server && isGet && !options.skipCache) {
      const procCached = serverProcessGetCache.get(cacheKey)
      if (procCached && procCached.expiresAt > Date.now()) {
        return procCached.body as ApiResponse<T>
      }
    }

    // Deduplicación de peticiones GET simultáneas en vuelo (solo sin AbortSignal dedicado para respetar cancelaciones individuales)
    const canDeduplicateInflight = isGet && !options.skipCache && !options.signal
    if (canDeduplicateInflight && inflightGetRequests.has(cacheKey)) {
      return (await inflightGetRequests.get(cacheKey)) as ApiResponse<T>
    }

    // Buscar entrada previa si aplica
    const cachedEntry = isGet && !options.skipCache ? getCacheEntry<T>(cacheKey) : null

    // Preparar cabeceras
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(options.headers || {}),
    }

    if (method !== 'GET' && options.body && !(options.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json'
    }

    // Si existe ETag previo para GET, inyectar If-None-Match
    if (isGet && cachedEntry?.etag && !options.skipCache) {
      headers['If-None-Match'] = cachedEntry.etag
    }

    const executeFetch = async (attempt = 0): Promise<ApiResponse<T>> => {
      try {
        const response = await $fetch.raw<ApiResponse<T>>(fullUrl, {
          method,
          query,
          headers,
          body: options.body,
          signal: options.signal,
          ignoreResponseError: true,
        })

        // Backoff automático ante rate limit 429 durante generación estática (`pnpm generate`)
        if (import.meta.server && response.status === 429 && attempt < 2) {
          const retrySec = Math.min(
            65,
            Math.max(2, parseRetryAfter(response.headers.get('retry-after')) ?? 10)
          )
          await sleepMs((retrySec + 1) * 1000)
          return executeFetch(attempt + 1)
        }

        // 1. Manejo transparente de HTTP 304 Not Modified
        if (response.status === 304) {
          if (cachedEntry) {
            cachedEntry.timestamp = Date.now()
            setCacheEntry(cacheKey, cachedEntry)
            return cachedEntry.data
          }
          return {
            success: true,
            message: 'Sin modificaciones',
            data: null as unknown as T,
          }
        }

        // 2. Manejo de HTTP 204 No Content
        if (response.status === 204) {
          return {
            success: true,
            message: 'Operación completada',
            data: null as unknown as T,
          }
        }

        // 3. Manejo de respuestas 2xx
        if (response.status >= 200 && response.status < 300) {
          const body = (response._data || {}) as ApiResponse<T>
          const etag = response.headers.get('etag') || response.headers.get('ETag')

          if (isGet && !options.skipCache) {
            if (etag) {
              const newEntry: ETagCacheEntry<T> = {
                etag,
                data: body,
                timestamp: Date.now(),
                ttl,
              }
              setCacheEntry(cacheKey, newEntry)
            }
            if (import.meta.server) {
              serverProcessGetCache.set(cacheKey, {
                body,
                expiresAt: Date.now() + PRERENDER_CACHE_TTL_MS,
              })
            }
          }

          return body
        }

        // 4. Códigos de error HTTP (4xx, 5xx)
        throw normalizeError({
          statusCode: response.status,
          data: response._data,
          headers: response.headers,
        })
      } catch (err: any) {
        const status = Number(err.statusCode || err.status || err.response?.status || 0)
        if (status === 304 && cachedEntry) {
          cachedEntry.timestamp = Date.now()
          setCacheEntry(cacheKey, cachedEntry)
          return cachedEntry.data
        }

        throw normalizeError(err)
      }
    }

    if (canDeduplicateInflight) {
      const promise = executeFetch().finally(() => {
        inflightGetRequests.delete(cacheKey)
      })
      inflightGetRequests.set(cacheKey, promise)
      return await promise
    }

    return await executeFetch()
  }

  // =========================================================================
  // Métodos de Endpoints de Negocio
  // =========================================================================

  const resolvePlatformSlug = (options?: ApiClientRequestOptions): string => {
    return options?.platformSlug || apiPlatformSlug.value
  }

  const canFallbackNewsToMain = (options?: ApiClientRequestOptions): boolean => {
    return !options?.platformSlug && platformSlug.value === 'news' && apiPlatformSlug.value === 'news'
  }

  /**
   * Obtiene la ficha de la plataforma activa
   */
  const getPlatformInfo = async (options?: ApiClientRequestOptions): Promise<ApiResponse<PlatformResource>> => {
    const target = resolvePlatformSlug(options)
    try {
      return await request<PlatformResource>(`/platforms/${target}`, options)
    } catch (err) {
      if (canFallbackNewsToMain(options) && (err as ApiError)?.status === 404) {
        return request<PlatformResource>('/platforms/laguialinux', options)
      }
      throw err
    }
  }

  /**
   * Obtiene el árbol completo de categorías y subcategorías
   */
  const getCategories = async (options?: ApiClientRequestOptions): Promise<ApiResponse<CategoryResource[]>> => {
    const target = resolvePlatformSlug(options)
    const query: Record<string, any> = { ...(options?.query || {}) }
    if (!options?.platformSlug && platformSlug.value === 'news' && target !== 'news' && !query.type) {
      query.type = 'news'
    }
    const reqOptions: ApiClientRequestOptions | undefined =
      Object.keys(query).length > 0 ? { ...(options || {}), query } : options
    try {
      const res = await request<CategoryResource[]>(`/platforms/${target}/categories`, reqOptions)
      const isUnmodified304 = res?.success === true && res?.data === null && res?.message === 'Sin modificaciones'
      if (!isUnmodified304 && canFallbackNewsToMain(options) && (res?.data == null || (Array.isArray(res.data) && res.data.length === 0))) {
        return await request<CategoryResource[]>('/platforms/laguialinux/categories', {
          ...(options || {}),
          query: { ...(options?.query || {}), type: 'news' },
        })
      }
      return res
    } catch (err) {
      if (canFallbackNewsToMain(options) && (err as ApiError)?.status === 404) {
        return request<CategoryResource[]>('/platforms/laguialinux/categories', {
          ...(options || {}),
          query: { ...(options?.query || {}), type: 'news' },
        })
      }
      throw err
    }
  }

  /**
   * Obtiene las etiquetas de la plataforma
   */
  const getTags = async (options?: ApiClientRequestOptions): Promise<ApiResponse<TagResource[]>> => {
    const target = resolvePlatformSlug(options)
    const query: Record<string, any> = { ...(options?.query || {}) }
    if (!options?.platformSlug && platformSlug.value === 'news' && target !== 'news' && !query.type) {
      query.type = 'news'
    }
    const reqOptions: ApiClientRequestOptions | undefined =
      Object.keys(query).length > 0 ? { ...(options || {}), query } : options
    try {
      const res = await request<TagResource[]>(`/platforms/${target}/tags`, reqOptions)
      const isUnmodified304 = res?.success === true && res?.data === null && res?.message === 'Sin modificaciones'
      if (!isUnmodified304 && canFallbackNewsToMain(options) && (res?.data == null || (Array.isArray(res.data) && res.data.length === 0))) {
        return await request<TagResource[]>('/platforms/laguialinux/tags', {
          ...(options || {}),
          query: { ...(options?.query || {}), type: 'news' },
        })
      }
      return res
    } catch (err) {
      if (canFallbackNewsToMain(options) && (err as ApiError)?.status === 404) {
        return request<TagResource[]>('/platforms/laguialinux/tags', {
          ...(options || {}),
          query: { ...(options?.query || {}), type: 'news' },
        })
      }
      throw err
    }
  }

  /**
   * Lista contenidos con filtros y paginación
   */
  const getContents = async (
    params?: CollectionQueryParams,
    options?: ApiClientRequestOptions
  ): Promise<ApiPaginatedResponse<ContentResource>> => {
    const target = resolvePlatformSlug(options)
    const query: Record<string, any> = { ...(options?.query || {}), ...(params || {}) }
    if (!options?.platformSlug && platformSlug.value === 'news' && target !== 'news' && !query.type) {
      query.type = 'news'
    }
    try {
      const res = await request<ContentResource[]>(`/platforms/${target}/contents`, {
        ...options,
        query,
      }) as ApiPaginatedResponse<ContentResource>

      const isUnmodified304 = res?.success === true && res?.data === null && res?.message === 'Sin modificaciones'
      if (!isUnmodified304 && canFallbackNewsToMain(options) && (res?.data == null || (Array.isArray(res.data) && res.data.length === 0))) {
        // Si la plataforma `news` tiene contenidos propios publicados, no repetir consulta al buscar un filtro sin coincidencias
        const totalInNews = Number(res?.meta?.total ?? 0)
        const hasFilter = Boolean(query.q || query.category || query.tag || query.technology || query.from || query.to)
        if (hasFilter && platformIdCache.value['news_has_own_contents'] === 1) {
          return res
        }
        return await request<ContentResource[]>('/platforms/laguialinux/contents', {
          ...options,
          query: {
            ...query,
            type: 'news',
          },
        }) as ApiPaginatedResponse<ContentResource>
      }
      if (canFallbackNewsToMain(options) && Array.isArray(res?.data) && res.data.length > 0) {
        platformIdCache.value['news_has_own_contents'] = 1
      }
      return res
    } catch (err) {
      if (canFallbackNewsToMain(options) && (err as ApiError)?.status === 404) {
        return request<ContentResource[]>('/platforms/laguialinux/contents', {
          ...options,
          query: {
            ...query,
            type: 'news',
          },
        }) as Promise<ApiPaginatedResponse<ContentResource>>
      }
      throw err
    }
  }

  /**
   * Obtiene destacados, últimos contenidos y tendencia (72h) agrupados por tipo
   */
  const getHighlights = async (
    params?: HighlightsQueryParams,
    options?: ApiClientRequestOptions
  ): Promise<ApiResponse<ContentHighlightsData>> => {
    const target = resolvePlatformSlug(options)
    const query = { ...(options?.query || {}), ...(params || {}) }
    const hasNewsHighlights = (data?: ContentHighlightsData | null): boolean => {
      if (!data) return false
      const buckets = [data.featured, data.latest, data.trend]
      return buckets.some((b) => {
        if (Array.isArray(b)) return b.length > 0
        if (b && typeof b === 'object') {
          return Object.values(b).some((arr) => Array.isArray(arr) && arr.length > 0)
        }
        return false
      })
    }

    try {
      const res = await request<ContentHighlightsData>(`/platforms/${target}/contents/highlights`, {
        ...options,
        query,
      })
      const isUnmodified304 =
        res?.success === true && res?.data === null && res?.message === 'Sin modificaciones'
      if (!isUnmodified304 && canFallbackNewsToMain(options) && !hasNewsHighlights(res?.data)) {
        return await request<ContentHighlightsData>('/platforms/laguialinux/contents/highlights', {
          ...options,
          query,
        })
      }
      return res
    } catch (err) {
      if (canFallbackNewsToMain(options) && (err as ApiError)?.status === 404) {
        return request<ContentHighlightsData>('/platforms/laguialinux/contents/highlights', {
          ...options,
          query,
        })
      }
      throw err
    }
  }

  /**
   * Obtiene el detalle de un contenido por su slug
   */
  const getContentBySlug = async (
    slug: string,
    opts?: GetContentBySlugOptions,
    options?: ApiClientRequestOptions
  ): Promise<ApiResponse<ContentDetailResource>> => {
    const target = resolvePlatformSlug(options)
    const queryParams = {
      include: opts?.include ?? 'seo,taxonomies',
      ...(opts?.format ? { format: opts.format } : {}),
      ...(options?.query || {}),
    }
    try {
      return await request<ContentDetailResource>(`/platforms/${target}/contents/${slug}`, {
        ...options,
        query: queryParams,
      })
    } catch (err) {
      if (canFallbackNewsToMain(options) && (err as ApiError)?.status === 404) {
        return request<ContentDetailResource>(`/platforms/laguialinux/contents/${slug}`, {
          ...options,
          query: queryParams,
        })
      }
      throw err
    }
  }

  /**
   * Obtiene una página específica de un contenido (por orden numérico o por slug)
   */
  const getContentPage = async (
    slug: string,
    pageOrderOrSlug: number | string,
    opts?: GetContentPageOptions,
    options?: ApiClientRequestOptions
  ): Promise<ApiResponse<ContentPageResource>> => {
    const target = resolvePlatformSlug(options)
    const isNumeric = typeof pageOrderOrSlug === 'number' || /^\d+$/.test(String(pageOrderOrSlug).trim())
    const suffix = isNumeric ? `/pages/${pageOrderOrSlug}` : `/pages/slug/${pageOrderOrSlug}`

    const queryParams = {
      ...(opts?.format ? { format: opts.format } : {}),
      ...(options?.query || {}),
    }

    try {
      return await request<ContentPageResource>(`/platforms/${target}/contents/${slug}${suffix}`, {
        ...options,
        query: queryParams,
      })
    } catch (err) {
      if (canFallbackNewsToMain(options) && (err as ApiError)?.status === 404) {
        return request<ContentPageResource>(`/platforms/laguialinux/contents/${slug}${suffix}`, {
          ...options,
          query: queryParams,
        })
      }
      throw err
    }
  }

  /**
   * Envía un mensaje de contacto (5 peticiones/hora por IP)
   */
  const postContact = (
    payload: ContactMessagePayload,
    options?: ApiClientRequestOptions
  ): Promise<ApiResponse<null>> => {
    return request<null>('/contact-messages', {
      ...options,
      method: 'POST',
      body: payload,
    })
  }

  /**
   * Resuelve dinámicamente el ID numérico real de la plataforma activa desde la API V2
   * (p. ej. laguialinux -> id 2, news -> id 5) sin valores mágicos hardcodeados.
   */
  const resolvePlatformId = async (options?: ApiClientRequestOptions): Promise<number | undefined> => {
    const target = resolvePlatformSlug(options)
    if (platformIdCache.value[target]) {
      return platformIdCache.value[target]
    }
    try {
      const info = await getPlatformInfo(options)
      const id = Number(info?.data?.id)
      if (Number.isFinite(id) && id > 0) {
        platformIdCache.value[target] = id
        return id
      }
    } catch {
      // Si falla la resolución previa, se omite platform_id para que el backend resuelva por Host
    }
    return undefined
  }

  /**
   * Suscribe una dirección a la newsletter de la plataforma activa
   */
  const postNewsletterSubscription = async (
    payload: NewsletterSubscriptionPayload,
    options?: ApiClientRequestOptions
  ): Promise<ApiResponse<null>> => {
    const resolvedPlatformId = payload.platform_id ?? (await resolvePlatformId(options))
    return request<null>('/newsletter/subscriptions', {
      ...options,
      method: 'POST',
      body: {
        ...payload,
        privacy_accepted: payload.privacy_accepted ?? true,
        ...(resolvedPlatformId ? { platform_id: resolvedPlatformId } : {}),
      },
    })
  }

  /**
   * Reenvía el correo de verificación de suscripción con patrón anti-enumeración
   */
  const resendNewsletterVerification = async (
    email: string,
    options?: ApiClientRequestOptions
  ): Promise<ApiResponse<null>> => {
    const resolvedPlatformId = await resolvePlatformId(options)
    return request<null>('/newsletter/subscriptions/verification', {
      ...options,
      method: 'POST',
      body: {
        email,
        ...(resolvedPlatformId ? { platform_id: resolvedPlatformId } : {}),
      },
    })
  }

  /**
   * Confirma una suscripción mediante su token de verificación
   */
  const confirmNewsletter = (
    token: string,
    options?: ApiClientRequestOptions
  ): Promise<ApiResponse<null>> => {
    return request<null>(`/newsletter/subscriptions/${token}/confirmation`, {
      ...options,
      method: 'POST',
    })
  }

  /**
   * Cancela una suscripción mediante su token de baja
   */
  const unsubscribeNewsletter = (
    token: string,
    options?: ApiClientRequestOptions
  ): Promise<ApiResponse<null>> => {
    return request<null>(`/newsletter/subscriptions/${token}`, {
      ...options,
      method: 'DELETE',
    })
  }

  /**
   * Limpia entradas de la caché SWR (opcionalmente filtrando por prefijo de URL)
   */
  const clearCache = (prefix?: string): void => {
    if (prefix) {
      for (const key of Object.keys(memoryCache.value)) {
        if (key.includes(prefix)) {
          delete memoryCache.value[key]
        }
      }
      if (import.meta.client) {
        try {
          for (let i = sessionStorage.length - 1; i >= 0; i--) {
            const k = sessionStorage.key(i)
            if (k && k.startsWith(STORAGE_PREFIX) && k.includes(prefix)) {
              sessionStorage.removeItem(k)
            }
          }
        } catch {}
      }
    } else {
      memoryCache.value = {}
      if (import.meta.client) {
        try {
          for (let i = sessionStorage.length - 1; i >= 0; i--) {
            const k = sessionStorage.key(i)
            if (k && k.startsWith(STORAGE_PREFIX)) {
              sessionStorage.removeItem(k)
            }
          }
        } catch {}
      }
    }
  }

  return {
    baseUrl,
    platformSlug,
    apiPlatformSlug,
    request,
    getPlatformInfo,
    getCategories,
    getTags,
    getContents,
    getHighlights,
    getContentBySlug,
    getContentPage,
    postContact,
    resolvePlatformId,
    postNewsletterSubscription,
    resendNewsletterVerification,
    confirmNewsletter,
    unsubscribeNewsletter,
    clearCache,
  }
}
