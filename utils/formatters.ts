/**
 * Utilidades de formato deterministas para fechas y textos (seguras para SSR/hidratación)
 */
export const DEFAULT_DISPLAY_TIMEZONE = 'Europe/Madrid'

export const formatDate = (dateStr?: string | null): string => {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return String(dateStr)
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: DEFAULT_DISPLAY_TIMEZONE,
  }).format(date)
}

export const formatYear = (dateStr?: string | null): string => {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('es-ES', {
    year: 'numeric',
    timeZone: DEFAULT_DISPLAY_TIMEZONE,
  }).format(date)
}

export const formatRelativeDate = (dateStr?: string | null, nowMs: number = Date.now()): string => {
  if (!dateStr) return 'Reciente'
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return String(dateStr)

  const diffMs = nowMs - date.getTime()
  const diffMinutes = Math.floor(diffMs / 60_000)

  if (diffMinutes < 1) return 'Hace un momento'
  if (diffMinutes < 60) return `Hace ${diffMinutes} min`

  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) return diffHours === 1 ? 'Hace 1 hora' : `Hace ${diffHours} horas`

  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Ayer'
  if (diffDays < 7) return `Hace ${diffDays} días`

  return formatDate(dateStr)
}

export const slugify = (text: string): string => {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^\w-]+/g, '')
    .replace(/--+/g, '-')
}
