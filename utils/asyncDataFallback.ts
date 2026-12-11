/**
 * utils/asyncDataFallback.ts
 * Preservación resiliente de payloads hidratados/prerenderizados (SSG / _payload.json)
 * ante errores transitorios de red, CORS, timeout, 429 o 5xx durante la revalidación
 * en cliente (`onMounted -> refresh()`).
 *
 * Regla de integridad:
 * - Solo un `HTTP 404` confirmado por la API invalida un recurso previamente hidratado.
 * - Errores de red/CORS (`status === 0`), `429` o `5xx` preservan el estado válido previo
 *   asociado a esa misma clave de `useAsyncData`, evitando páginas en blanco o falsos 404.
 *
 * Licencia: GNU AGPLv3
 */

export interface NuxtPayloadContainerLike {
  isHydrating?: boolean
  hooks?: {
    hookOnce?: (name: string, callback: () => void) => void
  }
  payload?: {
    data?: Record<string, any>
  }
  static?: {
    data?: Record<string, any>
  }
}

export interface AsyncDataErrorResolution<T> {
  data: T | null
  preserved: boolean
  notFound: boolean
}

const MAX_SNAPSHOTS_PER_APP = 128
const preservedSnapshotStore = new WeakMap<object, Map<string, any>>()

function getSnapshotMap(
  nuxtApp: NuxtPayloadContainerLike | null | undefined,
  createIfMissing = false
): Map<string, any> | null {
  if (!nuxtApp || typeof nuxtApp !== 'object') return null
  let map = preservedSnapshotStore.get(nuxtApp)
  if (!map && createIfMissing) {
    map = new Map<string, any>()
    preservedSnapshotStore.set(nuxtApp, map)
  }
  return map || null
}

/**
 * Espera a que concluya la hidratación inicial de `<Suspense>` en Nuxt 4 (`nuxtApp.isHydrating === false`)
 * antes de disparar `refresh()` en `onMounted`.
 *
 * En Nuxt 4, `onMounted` de las páginas dentro de `<Suspense>` se ejecuta mientras `nuxtApp.isHydrating`
 * sigue siendo `true`, lo que haría que `asyncData.execute()` cortocircuite devolviendo `payload.data[key]`
 * sin consultar realmente a la API V2.
 */
export async function waitForHydrationComplete(
  nuxtApp: NuxtPayloadContainerLike | null | undefined
): Promise<void> {
  if (!nuxtApp?.isHydrating) return
  await new Promise<void>((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      queueMicrotask(resolve)
    }
    const timer = setTimeout(finish, 1500)
    if (typeof nuxtApp.hooks?.hookOnce === 'function') {
      nuxtApp.hooks.hookOnce('app:suspense:resolve', finish)
    } else {
      finish()
    }
  })
}

/**
 * Registra una instantánea válida asociada a `key` en un `WeakMap` ligado a `nuxtApp`,
 * protegiendo el payload hidratado frente a la limpieza automática `purgeCachedData` de Nuxt 4
 * cuando el usuario alterna filtros/paginación y regresa a una clave previamente hidratada sin red.
 */
export function rememberPreservedAsyncData<T>(
  nuxtApp: NuxtPayloadContainerLike | null | undefined,
  key: string,
  value: T | null | undefined,
  isValid?: (candidate: T) => boolean
): void {
  if (!nuxtApp || !key || value === undefined || value === null) return
  if (isValid && !isValid(value)) return
  const map = getSnapshotMap(nuxtApp, true)
  if (!map) return
  if (map.has(key)) {
    map.delete(key)
  }
  map.set(key, value)
  if (map.size > MAX_SNAPSHOTS_PER_APP) {
    const oldestKey = map.keys().next().value
    if (oldestKey !== undefined) {
      map.delete(oldestKey)
    }
  }
}

/**
 * Extrae de forma segura el código de estado HTTP numérico de cualquier error normalizado o de red.
 */
export function extractErrorStatus(err: unknown): number {
  if (!err || typeof err !== 'object') return 0
  const anyErr = err as Record<string, any>
  const raw =
    anyErr.status ??
    anyErr.statusCode ??
    anyErr.response?.status ??
    anyErr.cause?.status ??
    anyErr.cause?.statusCode ??
    0
  const num = Number(raw)
  return Number.isFinite(num) && num > 0 ? num : 0
}

/**
 * Determina si un fallo corresponde exclusivamente a un `HTTP 404` confirmado por la API
 * (descartando errores de red, CORS, DNS, timeouts, 429 o 5xx).
 */
export function isConfirmedNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const anyErr = err as Record<string, any>
  if (anyErr.isNetworkError === true) return false
  return extractErrorStatus(err) === 404
}

/**
 * Detecta respuestas `304 Not Modified` sin cuerpo local en `sessionStorage` para no confundirlas con `404`.
 */
export function isUnmodifiedEmptyResponse(res: unknown): boolean {
  if (!res || typeof res !== 'object') return false
  const anyRes = res as Record<string, any>
  return anyRes.success === true && anyRes.data === null && anyRes.message === 'Sin modificaciones'
}

/**
 * Recupera el estado válido previamente hidratado o resuelto para la clave exacta `key`
 * desde `nuxtApp.payload.data[key]`, `nuxtApp.static.data[key]` o el almacén de instantáneas.
 *
 * Nota: No lee `nuxtApp._asyncData[key].data.value` directamente sin validar porque durante
 * transiciones de clave reactiva Nuxt copia temporalmente el valor de la clave anterior.
 */
export function getPreservedAsyncData<T>(
  nuxtApp: NuxtPayloadContainerLike | null | undefined,
  key: string,
  isValid?: (candidate: T) => boolean
): T | null {
  if (!nuxtApp || !key) return null

  const snapshotMap = getSnapshotMap(nuxtApp, false)
  const candidates = [
    nuxtApp.payload?.data?.[key],
    nuxtApp.static?.data?.[key],
    snapshotMap?.get(key),
  ]
  for (const candidate of candidates) {
    if (candidate !== undefined && candidate !== null) {
      if (!isValid || isValid(candidate as T)) {
        rememberPreservedAsyncData(nuxtApp, key, candidate as T)
        return candidate as T
      }
    }
  }
  return null
}

/**
 * Elimina cualquier payload cacheado para `key` cuando la API confirma un `404` real.
 */
export function purgePreservedAsyncData(
  nuxtApp: NuxtPayloadContainerLike | null | undefined,
  key: string
): void {
  if (!nuxtApp || !key) return
  if (nuxtApp.payload?.data && key in nuxtApp.payload.data) {
    delete nuxtApp.payload.data[key]
  }
  if (nuxtApp.static?.data && key in nuxtApp.static.data) {
    delete nuxtApp.static.data[key]
  }
  const snapshotMap = getSnapshotMap(nuxtApp, false)
  if (snapshotMap?.has(key)) {
    snapshotMap.delete(key)
  }
}

/**
 * Resuelve el fallback seguro ante una excepción en `useAsyncData`:
 * - `404` confirmado -> purga caché e invalida (`data: null, preserved: false, notFound: true`).
 * - Red / CORS / 429 / 5xx con estado previo válido -> preserva (`data: prev, preserved: true, notFound: false`).
 * - Red / CORS / 429 / 5xx sin estado previo -> devuelve `data: null, preserved: false, notFound: false`.
 */
export function resolveAsyncDataErrorFallback<T>(
  err: unknown,
  nuxtApp: NuxtPayloadContainerLike | null | undefined,
  key: string,
  isValid?: (candidate: T) => boolean
): AsyncDataErrorResolution<T> {
  if (isConfirmedNotFoundError(err)) {
    purgePreservedAsyncData(nuxtApp, key)
    return {
      data: null,
      preserved: false,
      notFound: true,
    }
  }

  const preserved = getPreservedAsyncData<T>(nuxtApp, key, isValid)
  if (preserved !== null) {
    return {
      data: preserved,
      preserved: true,
      notFound: false,
    }
  }

  return {
    data: null,
    preserved: false,
    notFound: false,
  }
}
