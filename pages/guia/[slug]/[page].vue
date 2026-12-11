<script setup lang="ts">
/**
 * pages/guia/[slug]/[page].vue
 * Lector Secuencial Multipágina de Guías con Navegación Cuádruple (MOD-11, 100% API V2)
 * La Guía Linux — Ecosistema laguialinux.com
 * Licencia: GNU AGPLv3
 * Autor: Raúl Caro Pastorino (https://raupulus.dev)
 */

import type { ContentDetailResource, ContentPageResource, ContentResource } from '~/types'
import {
  extractPrimaryCategory,
  GUIDES_CANONICAL_DOMAIN,
  isExternalHref,
  resolveContentHref,
  resolveContentKind,
} from '~/utils/contentRouting'
import {
  formatCommand,
  isDestructiveCommand,
  type CopyMode,
} from '~/utils/terminalGuard'
import { extractCommandsFromContent } from '~/utils/contentParser'
import {
  getPreservedAsyncData,
  isConfirmedNotFoundError,
  isUnmodifiedEmptyResponse,
  purgePreservedAsyncData,
  rememberPreservedAsyncData,
  resolveAsyncDataErrorFallback,
  waitForHydrationComplete,
} from '~/utils/asyncDataFallback'
import DestructiveWarningModal from '~/components/DestructiveWarningModal.vue'
import ContentRenderer from '~/components/ContentRenderer.vue'

const nuxtApp = useNuxtApp()
const route = useRoute()
const router = useRouter()
const { platform, isNews } = usePlatform()
const api = useApiClient()

// 1. Slugs reactivos de la Guía y del Paso
const guideSlug = computed(() => {
  try {
    return decodeURIComponent(String(route.params.slug || ''))
  } catch {
    return String(route.params.slug || '')
  }
})

const stepParam = computed(() => {
  try {
    return decodeURIComponent(String(route.params.page || ''))
  } catch {
    return String(route.params.page || '')
  }
})

// 2. Consulta 100% desde API V2 (sin mocks ni comandos dd/badblocks falsos)
const fetchCompleted = ref(false)
const notFoundOnApi = ref(false)
let lastClientFetchAt = 0

interface GuideReaderPayload {
  guide: ContentDetailResource
  pages: ContentPageResource[]
  stepIndex: number
  currentStep: ContentPageResource | undefined
  stepBody: any
}

const readerAsyncKey = computed(
  () => `guide-reader-${platform.value.slug}-${guideSlug.value}-${stepParam.value}`
)
const isValidReaderPayload = (
  candidate: GuideReaderPayload | null | undefined
): candidate is GuideReaderPayload => {
  if (
    !candidate?.guide ||
    String(candidate.guide.slug || '').toLowerCase() !== guideSlug.value.toLowerCase()
  ) {
    return false
  }
  const step = candidate.currentStep
  if (!step) return Array.isArray(candidate.pages) && candidate.pages.length <= 1
  if (
    String(step.slug || '').toLowerCase() === stepParam.value.toLowerCase() ||
    String(step.order) === stepParam.value
  ) {
    return true
  }
  const num = parseInt(stepParam.value, 10)
  if (!isNaN(num) && candidate.stepIndex === num - 1) return true
  return Array.isArray(candidate.pages) && candidate.pages.length === 1 && candidate.stepIndex === 0
}

const {
  data: readerData,
  status,
  refresh: refreshReader,
} = await useAsyncData<GuideReaderPayload | null>(
  readerAsyncKey,
  async () => {
    const activeKey = readerAsyncKey.value
    const prevPayload = getPreservedAsyncData<GuideReaderPayload>(
      nuxtApp,
      activeKey,
      isValidReaderPayload
    )
    if (import.meta.client) lastClientFetchAt = Date.now()
    let guideRes: ContentDetailResource | null = null
    try {
      const res = await api.getContentBySlug(guideSlug.value, {
        include: 'pages,taxonomies,seo,related',
        format: 'editorjs',
      })
      if (res?.data) {
        guideRes = res.data
      } else if (isUnmodifiedEmptyResponse(res) && prevPayload) {
        notFoundOnApi.value = false
        fetchCompleted.value = true
        return prevPayload
      } else {
        purgePreservedAsyncData(nuxtApp, activeKey)
        notFoundOnApi.value = true
      }
    } catch (err: any) {
      fetchCompleted.value = true
      const fallback = resolveAsyncDataErrorFallback<GuideReaderPayload>(
        err,
        nuxtApp,
        activeKey,
        isValidReaderPayload
      )
      notFoundOnApi.value = fallback.notFound
      return fallback.data
    }

    if (!guideRes) {
      fetchCompleted.value = true
      return null
    }

    const pages: ContentPageResource[] =
      Array.isArray(guideRes.pages) && guideRes.pages.length > 0
        ? guideRes.pages
        : guideRes.first_page
          ? [guideRes.first_page]
          : []

    let stepIndex = pages.findIndex(
      (p) => p.slug === stepParam.value || String(p.order) === stepParam.value
    )
    if (stepIndex === -1) {
      const num = parseInt(stepParam.value, 10)
      if (!isNaN(num) && num >= 1 && num <= pages.length) {
        stepIndex = num - 1
      } else if (pages.length === 1) {
        stepIndex = 0
      } else {
        // Paso inexistente en una guía multipaso
        purgePreservedAsyncData(nuxtApp, activeKey)
        notFoundOnApi.value = true
        fetchCompleted.value = true
        return null
      }
    }

    const currentStepSummary = pages[stepIndex]
    let stepBody: any = currentStepSummary?.body || null

    if (!stepBody && stepIndex === 0 && guideRes.first_page?.body) {
      stepBody = guideRes.first_page.body
    }

    if (!stepBody && currentStepSummary) {
      try {
        const pageIdentifier =
          currentStepSummary.slug || String(currentStepSummary.order ?? stepIndex + 1)
        const pageRes = await api.getContentPage(guideSlug.value, pageIdentifier, {
          format: 'editorjs',
        })
        if (pageRes?.data?.body) {
          stepBody = pageRes.data.body
        }
      } catch (stepErr: any) {
        if (!isConfirmedNotFoundError(stepErr) && prevPayload?.stepBody) {
          stepBody = prevPayload.stepBody
        }
      }
    }

    notFoundOnApi.value = false
    fetchCompleted.value = true

    const resolvedPayload: GuideReaderPayload = {
      guide: guideRes,
      pages,
      stepIndex,
      currentStep: currentStepSummary,
      stepBody: stepBody || '',
    }
    rememberPreservedAsyncData(nuxtApp, activeKey, resolvedPayload, isValidReaderPayload)
    return resolvedPayload
  },
  {
    watch: [guideSlug, stepParam],
  }
)

if (readerData.value?.guide) {
  fetchCompleted.value = true
  rememberPreservedAsyncData(nuxtApp, readerAsyncKey.value, readerData.value, isValidReaderPayload)
}

if (import.meta.server && !readerData.value?.guide) {
  throw createError({
    statusCode: 404,
    statusMessage: `Guía o paso "${guideSlug.value}/${stepParam.value}" no encontrado`,
    fatal: true,
  })
}

const checkClientReaderExists = () => {
  if (!import.meta.client) return
  if (status.value === 'pending' || !fetchCompleted.value) return
  if (readerData.value?.guide) {
    const kind = resolveContentKind(readerData.value.guide, 'laguialinux')
    if (kind === 'news' || kind === 'blog' || isNews.value) {
      const targetHref = resolveContentHref(readerData.value.guide, platform.value.slug)
      if (targetHref !== route.path) {
        navigateTo(targetHref, {
          redirectCode: 301,
          external: isExternalHref(targetHref),
          replace: true,
        })
        return
      }
    }
  }
  if (!readerData.value?.guide && notFoundOnApi.value) {
    showError({
      statusCode: 404,
      statusMessage: `Guía o paso "${guideSlug.value}/${stepParam.value}" no encontrado`,
      fatal: false,
    })
  }
}

watch([guideSlug, stepParam, fetchCompleted, () => status.value], () => {
  checkClientReaderExists()
})

const activeReaderPayload = computed(() =>
  isValidReaderPayload(readerData.value) ? readerData.value : null
)
const guide = computed(() => activeReaderPayload.value?.guide)
const primaryCategory = computed(() => extractPrimaryCategory(guide.value))
const pages = computed(() => activeReaderPayload.value?.pages || [])
const currentIndex = computed(() => activeReaderPayload.value?.stepIndex || 0)
const currentStep = computed(() => activeReaderPayload.value?.currentStep)
const stepBody = computed(() => activeReaderPayload.value?.stepBody || '')

const totalPages = computed(() => pages.value.length || 1)
const currentStepNumber = computed(() => currentIndex.value + 1)
const progressPercent = computed(() =>
  Math.round((currentStepNumber.value / totalPages.value) * 100)
)

const isFirstStep = computed(() => currentIndex.value === 0)
const isLastStep = computed(() => currentIndex.value === totalPages.value - 1)

const prevStep = computed(() =>
  currentIndex.value > 0 ? pages.value[currentIndex.value - 1] : null
)
const nextStep = computed(() =>
  currentIndex.value < totalPages.value - 1 ? pages.value[currentIndex.value + 1] : null
)

const getStepUrl = (p: { slug?: string; order: number }) =>
  `/guia/${guideSlug.value}/${p.slug || String(p.order ?? 1)}`
const prevUrl = computed(() =>
  prevStep.value ? getStepUrl(prevStep.value) : `/guia/${guideSlug.value}`
)
const nextUrl = computed(() => (nextStep.value ? getStepUrl(nextStep.value) : null))

// 3. Navegación por Teclado (Flechas ← y →)
const handleKeydown = (e: KeyboardEvent) => {
  const tag = (e.target as HTMLElement)?.tagName?.toLowerCase()
  if (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    (e.target as HTMLElement)?.isContentEditable
  ) {
    return
  }
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
    return
  }
  if (e.key === 'ArrowLeft' && prevUrl.value) {
    router.push(prevUrl.value)
  } else if (e.key === 'ArrowRight' && nextUrl.value) {
    router.push(nextUrl.value)
  }
}

// 4. Selector Compacto Móvil
const onMobileStepSelect = (e: Event) => {
  const target = e.target as HTMLSelectElement
  if (target?.value) {
    router.push(target.value)
  }
}

// 5. Motor de Copia Inteligente y Modal Destructivo (MOD-12)
const pendingCopyCmd = ref('')
const showSafetyModal = ref(false)
const copyFeedbackText = ref('Copiar comandos')

const stepCommandsText = computed(() => extractCommandsFromContent(stepBody.value))
const hasCommandsInStep = computed(() =>
  Boolean(stepCommandsText.value && stepCommandsText.value.trim().length > 0)
)
const destructiveCheck = computed(() => isDestructiveCommand(stepCommandsText.value))

const executeSmartCopy = (mode: CopyMode = 'clean') => {
  if (!hasCommandsInStep.value) {
    copyFeedbackText.value = 'Sin comandos'
    setTimeout(() => {
      copyFeedbackText.value = 'Copiar comandos'
    }, 2000)
    return
  }

  const formatted = formatCommand(stepCommandsText.value, mode)
  const check = isDestructiveCommand(formatted)

  if (check.isDestructive) {
    pendingCopyCmd.value = formatted
    showSafetyModal.value = true
  } else {
    performClipboardCopy(formatted)
  }
}

const performClipboardCopy = (text: string) => {
  if (import.meta.client) {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        copyFeedbackText.value = '¡Copiado limpio!'
        setTimeout(() => {
          copyFeedbackText.value = 'Copiar comandos'
        }, 2500)
      })
      .catch(() => {
        const textarea = document.createElement('textarea')
        textarea.value = text
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        document.execCommand('copy')
        document.body.removeChild(textarea)
        copyFeedbackText.value = '¡Copiado limpio!'
        setTimeout(() => {
          copyFeedbackText.value = 'Copiar comandos'
        }, 2500)
      })
  }
}

const confirmDestructiveCopy = () => {
  if (pendingCopyCmd.value) {
    performClipboardCopy(pendingCopyCmd.value)
    showSafetyModal.value = false
    pendingCopyCmd.value = ''
  }
}

const closeSafetyModal = () => {
  showSafetyModal.value = false
  pendingCopyCmd.value = ''
}

// 6. Guías Relacionadas Reales para Banner Final
const readerRelatedAsyncKey = `guide-reader-related-${platform.value.slug}`
const isValidReaderRelated = (items: unknown): items is ContentResource[] =>
  Array.isArray(items) && items.length > 0
const { data: fallbackRelatedData, refresh: refreshRelated } = await useAsyncData<
  ContentResource[]
>(readerRelatedAsyncKey, async () => {
  const prevRelated = getPreservedAsyncData<ContentResource[]>(
    nuxtApp,
    readerRelatedAsyncKey,
    isValidReaderRelated
  )
  try {
    const res = await api.getContents({ type: 'guide', per_page: 5, sort: '-published_at' })
    if (Array.isArray(res?.data)) {
      rememberPreservedAsyncData(nuxtApp, readerRelatedAsyncKey, res.data, isValidReaderRelated)
      return res.data
    }
    if (isUnmodifiedEmptyResponse(res) && prevRelated) return prevRelated
    return []
  } catch (err) {
    const fallback = resolveAsyncDataErrorFallback<ContentResource[]>(
      err,
      nuxtApp,
      readerRelatedAsyncKey,
      isValidReaderRelated
    )
    return fallback.data ?? []
  }
})

if (isValidReaderRelated(fallbackRelatedData.value)) {
  rememberPreservedAsyncData(nuxtApp, readerRelatedAsyncKey, fallbackRelatedData.value)
}

const relatedGuides = computed<ContentResource[]>(() => {
  if (Array.isArray(guide.value?.related) && guide.value!.related.length > 0) {
    return guide.value!.related.filter((g) => g.slug !== guideSlug.value).slice(0, 3)
  }
  return (fallbackRelatedData.value || [])
    .filter((g) => g.slug !== guideSlug.value)
    .slice(0, 3)
})

let isComponentUnmounted = false

onMounted(async () => {
  if (import.meta.client) {
    window.addEventListener('keydown', handleKeydown)
  }
  await waitForHydrationComplete(nuxtApp)
  if (isComponentUnmounted) return
  if (Date.now() - lastClientFetchAt > 3000) {
    await refreshReader()
    if (!isComponentUnmounted) {
      refreshRelated()
    }
  }
  if (!isComponentUnmounted) {
    checkClientReaderExists()
  }
})

onUnmounted(() => {
  isComponentUnmounted = true
  if (import.meta.client) {
    window.removeEventListener('keydown', handleKeydown)
  }
})

watch(
  () => route.params.page,
  () => {
    if (import.meta.client) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }
)

// 7. SEO con useSeoEngine (si es guía de 1 sola página 'principal', canonicalizar a /guia/{slug})
const stepCanonicalUrl = computed(() => {
  if (totalPages.value <= 1) {
    return `https://${GUIDES_CANONICAL_DOMAIN}/guia/${guideSlug.value}`
  }
  const activeSlug = currentStep.value?.slug || stepParam.value
  return `https://${GUIDES_CANONICAL_DOMAIN}/guia/${guideSlug.value}/${activeSlug}`
})

useSeoEngine(() => {
  const g = guide.value
  const seoBlock = g?.seo
  const cat = primaryCategory.value
  const stepTitle =
    totalPages.value <= 1
      ? seoBlock?.title || g?.seo_title || g?.title || 'Guía Técnica'
      : `Paso ${currentStepNumber.value}: ${currentStep.value?.title || g?.title || ''}`

  return {
    title: stepTitle,
    description:
      totalPages.value <= 1
        ? seoBlock?.description || g?.seo_description || g?.excerpt || 'Guía técnica GNU/Linux'
        : `Paso ${currentStepNumber.value} de la guía técnica ${g?.title || ''}: ${currentStep.value?.title || ''}`,
    canonicalUrl: stepCanonicalUrl.value,
    robotsDirective: seoBlock?.robots || undefined,
    imageUrl:
      seoBlock?.image ||
      g?.image?.url ||
      `https://${GUIDES_CANONICAL_DOMAIN}/assets/img/covers/cover_guias.webp`,
    imageAlt: seoBlock?.image_alt || g?.image?.alt || g?.title,
    type: 'article',
    publishedAt: g?.published_at,
    modifiedAt: g?.updated_at || g?.published_at,
    schemaType: 'TechArticle',
    breadcrumbs: [
      { name: 'Inicio', url: `https://${GUIDES_CANONICAL_DOMAIN}/` },
      { name: 'Guías', url: `https://${GUIDES_CANONICAL_DOMAIN}/guias` },
      ...(cat
        ? [{ name: cat.name, url: `https://${GUIDES_CANONICAL_DOMAIN}/categoria/${cat.slug}` }]
        : []),
      { name: g?.title || 'Guía', url: `https://${GUIDES_CANONICAL_DOMAIN}/guia/${guideSlug.value}` },
      ...(totalPages.value > 1
        ? [{ name: `Paso ${currentStepNumber.value}`, url: stepCanonicalUrl.value }]
        : []),
    ],
  }
})
</script>

<template>
  <div class="min-h-screen flex flex-col">

    <!-- SKELETON DE CARGA EN CLIENTE (SPA FALLBACK) -->
    <div v-if="!guide && status === 'pending'" class="max-w-7xl mx-auto w-full px-4 lg:px-8 py-12 space-y-6 animate-pulse">
      <div class="h-4 w-56 bg-slate-800 rounded"></div>
      <div class="h-10 w-2/3 bg-slate-800 rounded"></div>
      <div class="h-96 w-full bg-slate-900 border border-slate-800 rounded-3xl"></div>
    </div>

    <!-- ERROR DE CONEXIÓN -->
    <div v-else-if="!guide && !notFoundOnApi" class="max-w-2xl mx-auto px-4 py-20 text-center space-y-4">
      <h1 class="font-heading text-2xl font-bold text-white">No se pudo cargar este paso de la guía</h1>
      <p class="text-sm text-slate-400">Verifica tu conexión con la API e inténtalo de nuevo.</p>
      <button
        type="button"
        @click="refreshReader()"
        class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-bold cursor-pointer"
      >
        Reintentar carga
      </button>
    </div>

    <template v-else-if="guide">
      <!-- 1. PESTAÑAS HORIZONTALES SUPERIORES (TOP TABS) -->
      <div v-if="pages.length > 0" class="bg-slate-950 border-b border-slate-800 px-4 py-2 sticky top-[57px] z-30 shadow-md">
        <div class="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div class="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none text-xs font-mono">
            <span class="text-slate-400 uppercase font-bold mr-1 hidden sm:inline">Pasos:</span>

            <NuxtLink
              v-for="(p, idx) in pages"
              :key="p.id"
              :to="getStepUrl(p)"
              class="px-3 py-1.5 rounded-lg whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer"
              :class="idx === currentIndex
                ? 'bg-emerald-600 text-white font-bold border border-emerald-500 shadow-sm'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800'"
              :aria-current="idx === currentIndex ? 'step' : undefined"
            >
              <span :class="idx === currentIndex ? 'text-white font-bold' : 'text-slate-400 font-bold'">{{ idx + 1 }}.</span>
              <span>{{ (p.title || `Paso ${idx + 1}`).replace(/^Paso \d+:\s*/, '') }}</span>
            </NuxtLink>
          </div>

          <div class="text-[11px] font-mono text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded border border-emerald-500/20 whitespace-nowrap hidden md:block">
            Paso {{ currentStepNumber }} de {{ totalPages }} ({{ progressPercent }}%)
          </div>
        </div>
      </div>

      <!-- SELECTOR RÁPIDO PARA DISPOSITIVOS MÓVILES -->
      <div v-if="pages.length > 1" class="md:hidden bg-slate-900 border-b border-slate-800 px-4 py-2.5">
        <label for="mobile-step-select" class="block text-[11px] font-mono text-slate-400 mb-1">
          Ir rápidamente al paso:
        </label>
        <select
          id="mobile-step-select"
          :value="currentStep ? getStepUrl(currentStep) : ''"
          @change="onMobileStepSelect"
          class="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
        >
          <option
            v-for="(p, idx) in pages"
            :key="p.id"
            :value="getStepUrl(p)"
          >
            Paso {{ idx + 1 }}: {{ p.title }}
          </option>
        </select>
      </div>

      <!-- BREADCRUMBS MIGA DE PAN -->
      <nav class="max-w-7xl mx-auto w-full px-4 lg:px-8 pt-6 pb-0 text-xs text-slate-300 font-mono flex items-center gap-2 flex-wrap" aria-label="Ruta de navegación">
        <NuxtLink to="/" class="text-slate-400 hover:text-emerald-400 transition-colors">Inicio</NuxtLink>
        <span aria-hidden="true" class="text-slate-500">/</span>
        <NuxtLink to="/guias" class="text-slate-400 hover:text-emerald-400 transition-colors">Guías</NuxtLink>
        <template v-if="primaryCategory">
          <span aria-hidden="true" class="text-slate-500">/</span>
          <NuxtLink
            :to="`/categoria/${primaryCategory.slug}`"
            class="text-slate-400 hover:text-emerald-400 transition-colors"
          >
            {{ primaryCategory.name }}
          </NuxtLink>
        </template>
        <span aria-hidden="true" class="text-slate-500">/</span>
        <NuxtLink
          :to="`/guia/${guideSlug}`"
          class="text-slate-400 hover:text-emerald-400 transition-colors truncate max-w-xs"
        >
          {{ guide.title }}
        </NuxtLink>
        <span aria-hidden="true" class="text-slate-500">/</span>
        <span class="text-slate-200 font-semibold truncate">Paso {{ currentStepNumber }}</span>
      </nav>

      <!-- 2. LAYOUT PRINCIPAL: CONTENIDO (8 cols) + SIDEBAR STICKY (4 cols) -->
      <div class="max-w-7xl mx-auto w-full px-4 lg:px-8 py-8 flex-1">
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-8">

          <!-- COLUMNA PRINCIPAL DE LECTURA -->
          <div class="lg:col-span-8 space-y-6 min-w-0">

            <!-- Encabezado del Paso -->
            <div>
              <div class="flex items-center gap-2 text-xs font-mono text-slate-400 mb-2">
                <span class="text-emerald-400 font-bold">Paso {{ currentStepNumber }}</span>
                <span>•</span>
                <NuxtLink :to="`/guia/${guideSlug}`" class="hover:underline truncate max-w-xs">
                  {{ guide.title }}
                </NuxtLink>
                <span>•</span>
                <span>Paso {{ currentStepNumber }} de {{ totalPages }}</span>
              </div>
              <h1 class="text-2xl sm:text-3xl md:text-4xl font-black text-white tracking-tight leading-snug font-heading">
                {{ currentStep?.title || guide.title }}
              </h1>
            </div>

            <!-- Alerta de Seguridad si es destructivo -->
            <div
              v-if="destructiveCheck.isDestructive"
              role="alert"
              class="rounded-xl border-l-4 border-amber-500 bg-amber-950/20 p-4 border border-amber-500/30 shadow-md"
            >
              <div class="flex items-start gap-3">
                <div aria-hidden="true" class="text-amber-400 text-xl font-bold">⚠️</div>
                <div class="text-xs text-amber-200 leading-relaxed">
                  <strong class="font-bold text-amber-300 uppercase tracking-wide block mb-1">
                    Atención: Operación de Alto Riesgo
                  </strong>
                  {{ destructiveCheck.reason || 'Este paso contiene comandos que realizan modificaciones directas sobre el sistema o unidades de disco.' }} Revisa detalladamente los identificadores antes de ejecutarlos.
                </div>
              </div>
            </div>

            <!-- CUERPO TÉCNICO RENDERIZADO -->
            <ContentRenderer :content="stepBody" />

            <!-- BOTÓN DE COPIADO INTELIGENTE INTEGRADO PARA BLOQUES CLI -->
            <div
              v-if="hasCommandsInStep"
              class="bg-slate-950 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono shadow-md"
            >
              <span class="text-slate-400 flex items-center gap-1.5">
                <span aria-hidden="true">💻</span> Copiar comandos de este paso:
              </span>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  @click="executeSmartCopy('clean')"
                  class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold transition-all shadow cursor-pointer"
                >
                  {{ copyFeedbackText }}
                </button>
                <button
                  type="button"
                  @click="executeSmartCopy('sudo')"
                  class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
                  title="Copiar con sudo añadido a cada línea"
                >
                  + sudo
                </button>
              </div>
            </div>

            <!-- PESTAÑAS HORIZONTALES INFERIORES -->
            <div v-if="pages.length > 1" class="pt-6 border-t border-slate-800">
              <span class="text-xs text-slate-400 font-mono uppercase tracking-wider block mb-3 font-semibold">
                Saltar a otra fase del manual:
              </span>
              <div class="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none text-xs font-mono">
                <NuxtLink
                  v-for="(p, idx) in pages"
                  :key="p.id"
                  :to="getStepUrl(p)"
                  class="px-3 py-1.5 rounded-lg whitespace-nowrap border cursor-pointer"
                  :class="idx === currentIndex
                    ? 'bg-emerald-600 text-white font-bold border-emerald-500'
                    : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border-slate-800'"
                >
                  {{ idx + 1 }}. {{ (p.title || `Paso ${idx + 1}`).replace(/^Paso \d+:\s*/, '') }}
                </NuxtLink>
              </div>
            </div>

            <!-- BOTONERA DE STEPPER ANTERIOR / SIGUIENTE -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
              <NuxtLink
                :to="prevUrl"
                class="p-4 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 text-left transition-colors group flex flex-col justify-between cursor-pointer"
              >
                <span class="text-[11px] font-mono text-slate-400 uppercase block mb-1 group-hover:text-emerald-400">
                  ← {{ isFirstStep ? 'Ficha Resumen' : 'Paso Anterior' }}
                </span>
                <span class="text-sm font-bold text-white block">
                  {{ isFirstStep ? 'Volver a la portada de la guía' : prevStep?.title }}
                </span>
              </NuxtLink>

              <NuxtLink
                v-if="nextStep"
                :to="nextUrl!"
                class="p-4 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500 text-right transition-colors group flex flex-col justify-between cursor-pointer"
              >
                <span class="text-[11px] font-mono text-emerald-400 uppercase block mb-1 font-bold">
                  Paso Siguiente →
                </span>
                <span class="text-sm font-bold text-white block group-hover:text-emerald-300">
                  {{ nextStep.title }}
                </span>
              </NuxtLink>

              <div
                v-else
                class="p-4 rounded-xl bg-emerald-950/20 border border-emerald-500/40 text-right flex flex-col justify-between"
              >
                <span class="text-[11px] font-mono text-emerald-400 uppercase block mb-1 font-bold">
                  🎉 Último Paso Completado
                </span>
                <span class="text-sm font-bold text-emerald-300 block">
                  Procedimiento finalizado con éxito
                </span>
              </div>
            </div>

            <!-- BANNER DE FINALIZACIÓN -->
            <section
              v-if="isLastStep"
              class="bg-slate-950 border border-emerald-500/40 rounded-3xl p-6 sm:p-8 mt-8 shadow-2xl space-y-4"
            >
              <div class="flex items-center gap-3 text-emerald-400">
                <span aria-hidden="true" class="text-3xl">🎉</span>
                <div>
                  <h2 class="text-xl font-bold text-white font-heading">
                    ¡Enhorabuena! Has completado la guía
                  </h2>
                  <p class="text-xs text-slate-400 font-mono">
                    Has recorrido {{ totalPages === 1 ? 'el manual completo' : `las ${totalPages} fases de esta guía` }}.
                  </p>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-3 pt-2">
                <NuxtLink
                  :to="`/guia/${guideSlug}`"
                  class="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-mono text-white transition-colors cursor-pointer"
                >
                  ← Volver al Resumen de la Guía
                </NuxtLink>
                <NuxtLink
                  to="/guias"
                  class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-xs font-mono transition-colors cursor-pointer"
                >
                  Explorar Más Guías Técnicas →
                </NuxtLink>
              </div>

              <div v-if="relatedGuides.length > 0" class="pt-4 border-t border-slate-800">
                <span class="text-xs font-mono uppercase text-slate-400 block mb-3 font-semibold">
                  Continúa aprendiendo con estas lecturas recomendadas:
                </span>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <template v-for="rel in relatedGuides" :key="rel.id || rel.slug">
                    <a
                      v-if="isExternalHref(resolveContentHref(rel, platform.slug))"
                      :href="resolveContentHref(rel, platform.slug)"
                      class="p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs text-white line-clamp-2"
                    >
                      {{ rel.title }}
                    </a>
                    <NuxtLink
                      v-else
                      :to="resolveContentHref(rel, platform.slug)"
                      class="p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs text-white line-clamp-2"
                    >
                      {{ rel.title }}
                    </NuxtLink>
                  </template>
                </div>
              </div>
            </section>

            <!-- ANUNCIO MULTIPLEX DE CIERRE -->
            <div class="my-8">
              <AdSlot type="ad-multiplex" slot-id="1000000005" />
            </div>

          </div>

          <!-- BARRA LATERAL FIJA DESKTOP -->
          <aside class="hidden lg:block lg:col-span-4">
            <div class="sticky top-24 space-y-6">

              <div class="bg-slate-950 border border-slate-800 rounded-2xl p-6 shadow-xl">
                <NuxtLink
                  :to="`/guia/${guideSlug}`"
                  class="text-xs font-mono text-slate-400 hover:text-white transition-colors flex items-center gap-1.5 mb-4 pb-3 border-b border-slate-800 cursor-pointer"
                >
                  <Icon name="lucide:arrow-left" class="w-3.5 h-3.5" />
                  <span>Volver a la ficha resumen</span>
                </NuxtLink>

                <div class="flex items-center justify-between mb-2">
                  <h2 class="text-xs font-bold text-slate-300 uppercase tracking-wider font-mono">
                    Progreso de la Guía
                  </h2>
                  <span class="text-xs text-emerald-400 font-mono font-bold">{{ progressPercent }}%</span>
                </div>

                <div class="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden mb-6">
                  <div
                    class="bg-emerald-500 h-full transition-all duration-500"
                    :style="{ width: `${progressPercent}%` }"
                  ></div>
                </div>

                <ol class="space-y-3 text-xs font-mono">
                  <li v-for="(p, idx) in pages" :key="p.id">
                    <NuxtLink
                      :to="getStepUrl(p)"
                      class="flex items-center gap-2.5 transition-colors p-1.5 rounded-lg cursor-pointer"
                      :class="idx === currentIndex
                        ? 'bg-emerald-500/10 text-emerald-400 font-bold border border-emerald-500/30'
                        : idx < currentIndex
                          ? 'text-slate-300 hover:text-white'
                          : 'text-slate-400 hover:text-slate-200'"
                    >
                      <span
                        class="w-6 h-6 rounded-full flex items-center justify-center font-bold text-[11px] shrink-0"
                        :class="idx === currentIndex
                          ? 'bg-emerald-500 text-slate-950'
                          : idx < currentIndex
                            ? 'bg-emerald-900/60 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'"
                      >
                        {{ idx < currentIndex ? '✓' : idx + 1 }}
                      </span>
                      <span class="truncate">{{ (p.title || `Paso ${idx + 1}`).replace(/^Paso \d+:\s*/, '') }}</span>
                    </NuxtLink>
                  </li>
                </ol>
              </div>

              <!-- Anuncio Rascacielos Sidebar (300x600) -->
              <AdSlot type="sticky-skyscraper" slot-id="1000000002" :sticky="true" />

            </div>
          </aside>

        </div>
      </div>

      <!-- 3. MODAL DE ADVERTENCIA PARA COMANDOS DESTRUCTIVOS (MOD-12) -->
      <DestructiveWarningModal
        v-model="showSafetyModal"
        :command="pendingCopyCmd"
        :reason="destructiveCheck.reason"
        :risk-level="destructiveCheck.riskLevel"
        @confirm="confirmDestructiveCopy"
        @cancel="closeSafetyModal"
      />
    </template>

  </div>
</template>
