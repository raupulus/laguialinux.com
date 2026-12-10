<!--
  components/CveAlertBanner.vue
  Banner reactivo de alerta de seguridad/CVE para noticias reales publicadas en las últimas 72h (MOD-16)
  La Guía Linux News — Ecosistema laguialinux.com
  Licencia: GNU AGPLv3
  Autor: Raúl Caro Pastorino (https://raupulus.dev)
-->

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { ContentResource } from '~/types'

export interface CveAlertData {
  cveId?: string | null
  title: string
  cvssScore?: number | null
  summary: string
  mitigationSlug: string
  dismissKey?: string
}

interface Props {
  alert?: CveAlertData | null
  newsItems?: ContentResource[]
  maxAgeHours?: number
}

const props = withDefaults(defineProps<Props>(), {
  alert: undefined,
  newsItems: undefined,
  maxAgeHours: 72,
})

const DISMISSED_KEY = 'lgl_dismissed_cves'
const CVE_ID_REGEX = /\bCVE-\d{4}-\d{4,7}\b/i
const CVSS_REGEX = /\bCVSS(?:\s*v?\d(?:\.\d)?)?\s*:?\s*(\d(?:\.\d)?|10(?:\.0)?)\b/i
const SECURITY_ALERT_REGEX = /\b(CVE|CVEs|zero[- ]day|RCE|vulnerabilidad(?:es)?|alerta\s+de\s+seguridad|alerta\s+cr[ií]tica|bolet[ií]n\s+de\s+seguridad|DSA-\d+)\b/i

const route = useRoute()
const api = useApiClient()

const fetchedNews = ref<ContentResource[]>([])
const dismissedIds = ref<string[]>([])
const isHydrated = ref(false)

const isWithinMaxAge = (publishedAt?: string | null): boolean => {
  if (!publishedAt) return false
  const publishedMs = Date.parse(publishedAt)
  if (Number.isNaN(publishedMs)) return false
  const ageMs = Date.now() - publishedMs
  const maxAgeMs = props.maxAgeHours * 60 * 60 * 1000
  // Permite un margen pequeño de desfase horario (-5 min) y máximo maxAgeHours (72h por defecto)
  return ageMs >= -5 * 60 * 1000 && ageMs <= maxAgeMs
}

const toAlertData = (item: ContentResource): CveAlertData => {
  const combined = `${item.title || ''} ${item.excerpt || ''}`
  const cveMatch = combined.match(CVE_ID_REGEX)
  const cvssMatch = combined.match(CVSS_REGEX)
  const parsedCvss = cvssMatch?.[1] ? Number(cvssMatch[1]) : null

  return {
    cveId: cveMatch ? cveMatch[0].toUpperCase() : null,
    title: item.title,
    cvssScore: parsedCvss !== null && !Number.isNaN(parsedCvss) ? parsedCvss : null,
    summary: item.excerpt || item.seo_description || '',
    mitigationSlug: `/noticia/${item.slug}`,
    dismissKey: cveMatch ? cveMatch[0].toUpperCase() : item.slug,
  }
}

const extractRecentSecurityAlert = (items: ContentResource[]): CveAlertData | null => {
  if (!Array.isArray(items) || items.length === 0) return null

  const currentSlug = typeof route.params.slug === 'string' ? route.params.slug : ''

  // Filtrar estrictamente a noticias reales publicadas en las últimas 72 horas
  const recent = items
    .filter((item) => item?.slug && item.slug !== currentSlug && isWithinMaxAge(item.published_at))
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))

  if (recent.length === 0) return null

  // Prioridad 1: noticia con identificador explícito CVE-YYYY-NNNN
  const explicitCve = recent.find((item) => CVE_ID_REGEX.test(`${item.title || ''} ${item.excerpt || ''}`))
  if (explicitCve) return toAlertData(explicitCve)

  // Prioridad 2: alerta o boletín de seguridad crítico (RCE, Zero-Day, CVEs, DSA, vulnerabilidades)
  const securityNews = recent.find((item) => SECURITY_ALERT_REGEX.test(`${item.title || ''} ${item.excerpt || ''}`))
  if (securityNews) return toAlertData(securityNews)

  return null
}

const resolvedAlert = computed<CveAlertData | null>(() => {
  if (props.alert !== undefined) {
    return props.alert
  }
  const sourceItems = props.newsItems !== undefined ? props.newsItems : fetchedNews.value
  return extractRecentSecurityAlert(sourceItems)
})

const activeDismissKey = computed<string>(() => {
  if (!resolvedAlert.value) return ''
  return resolvedAlert.value.dismissKey || resolvedAlert.value.cveId || resolvedAlert.value.mitigationSlug
})

const isVisible = computed<boolean>(() => {
  if (!isHydrated.value || !resolvedAlert.value) return false
  return !dismissedIds.value.includes(activeDismissKey.value)
})

onMounted(async () => {
  if (import.meta.client) {
    try {
      const stored = localStorage.getItem(DISMISSED_KEY)
      const parsed = stored ? JSON.parse(stored) : []
      if (Array.isArray(parsed)) {
        dismissedIds.value = parsed.map(String)
      }
    } catch {
      dismissedIds.value = []
    }
    isHydrated.value = true

    // Si no se pasa alerta ni listado desde el padre, consultar las últimas noticias reales de la API V2
    if (props.alert === undefined && props.newsItems === undefined) {
      try {
        const res = await api.getContents({ type: 'news', per_page: 10, sort: '-published_at' })
        if (Array.isArray(res?.data)) {
          fetchedNews.value = res.data
        }
      } catch {
        // Sin datos reales de API, no mostrar ninguna alerta falsa
      }
    }
  }
})

function dismissAlert() {
  const key = activeDismissKey.value
  if (import.meta.client && key) {
    if (!dismissedIds.value.includes(key)) {
      dismissedIds.value = [...dismissedIds.value, key]
      try {
        localStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissedIds.value))
      } catch {
        // Ignorar fallo de almacenamiento
      }
    }
  }
}
</script>

<template>
  <aside
    v-if="isVisible && resolvedAlert"
    class="max-w-7xl mx-auto w-full px-4"
    role="alert"
    aria-live="assertive"
  >
    <div class="p-3.5 sm:p-4 rounded-2xl bg-red-950/80 border border-red-500/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-xl text-red-100">

      <!-- Detalle de la Alerta -->
      <div class="flex items-start sm:items-center gap-2.5 min-w-0">
        <span class="flex h-3 w-3 relative shrink-0 mt-0.5 sm:mt-0">
          <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
          <span class="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
        </span>
        <span class="px-2 py-0.5 rounded-md bg-red-600 text-white font-mono font-black text-[10px] tracking-wider uppercase shrink-0 shadow-sm">
          {{ resolvedAlert.cveId ? 'ALERTA CVE CRÍTICA' : 'ALERTA DE SEGURIDAD' }}
        </span>
        <div class="space-y-0.5 min-w-0">
          <span v-if="resolvedAlert.cveId" class="font-mono text-red-300 font-bold mr-1">
            {{ resolvedAlert.cveId }}<template v-if="resolvedAlert.cvssScore"> (CVSS {{ resolvedAlert.cvssScore }})</template>:
          </span>
          <span class="text-slate-100 font-semibold">{{ resolvedAlert.title }}</span>
          <span v-if="resolvedAlert.summary" class="text-slate-300 hidden md:inline"> — {{ resolvedAlert.summary }}</span>
        </div>
      </div>

      <!-- Acciones (Ver Mitigación y Cerrar) -->
      <div class="flex items-center gap-3 shrink-0 self-end sm:self-center">
        <NuxtLink
          :to="resolvedAlert.mitigationSlug"
          class="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold font-mono text-[11px] transition-colors shadow flex items-center gap-1 cursor-pointer"
        >
          <span>Ver Detalles y Mitigación</span>
          <span>→</span>
        </NuxtLink>
        <button
          type="button"
          @click="dismissAlert"
          class="text-red-300 hover:text-white p-1 rounded-lg hover:bg-red-900/50 transition-colors cursor-pointer"
          aria-label="Descartar esta alerta de seguridad"
          title="Descartar alerta"
        >
          ✕
        </button>
      </div>

    </div>
  </aside>
</template>
