<!--
  components/KernelWatcherWidget.vue
  Monitor de versiones oficiales activas de kernel.org alimentado por /kernel-releases.json
  (prerenderizado en SSG y actualizado periódicamente por cron en el servidor web sin Node.js activo).
  Si no hay datos reales verificados, permanece oculto sin mostrar snapshots estáticos obsoletos.
  La Guía Linux News — Ecosistema laguialinux.com
  Licencia: GNU AGPLv3
  Autor: Raúl Caro Pastorino (https://raupulus.dev)
-->

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

interface KernelState {
  mainline: string | null
  stable: string | null
  lts: string[]
  latest_check?: string | null
  isStale?: boolean
}

const STORAGE_DATA_KEY = 'lgl_kernel_releases_v2_data'
const STORAGE_TS_KEY = 'lgl_kernel_releases_v2_ts'
const LEGACY_DATA_KEY = 'lgl_kernel_releases_data'
const LEGACY_TS_KEY = 'lgl_kernel_releases_ts'
const CACHE_TTL_MS = 6 * 60 * 60 * 1000 // 6 horas

const kernelData = ref<KernelState | null>(null)

const hasValidKernelData = computed(() => {
  return Boolean(kernelData.value?.stable || kernelData.value?.mainline)
})

const isValidPayload = (payload: any): payload is KernelState => {
  if (!payload || typeof payload !== 'object') return false
  if (payload.isStale === true) return false
  const hasMainline = typeof payload.mainline === 'string' && payload.mainline.trim().length > 0
  const hasStable = typeof payload.stable === 'string' && payload.stable.trim().length > 0
  return hasMainline || hasStable
}

const parseDirectKernelOrgJson = (raw: any): KernelState | null => {
  if (!raw || !Array.isArray(raw.releases)) return null
  let mainline: string | null = null
  let stable: string | null = null
  const lts: string[] = []
  for (const rel of raw.releases) {
    const moniker = String(rel?.moniker || '').toLowerCase()
    const version = String(rel?.version || '').trim()
    if (!version) continue
    if (moniker === 'mainline' && !mainline) mainline = version
    else if (moniker === 'stable' && !stable) stable = version
    else if (moniker === 'longterm' && lts.length < 3) lts.push(version)
  }
  if (!mainline && !stable) return null
  return {
    mainline,
    stable,
    lts,
    latest_check: new Date().toISOString(),
  }
}

const persistKernelState = (state: KernelState) => {
  kernelData.value = state
  try {
    localStorage.setItem(STORAGE_DATA_KEY, JSON.stringify(state))
    localStorage.setItem(STORAGE_TS_KEY, Date.now().toString())
  } catch {
    // Ignorar fallo de cuota en localStorage
  }
}

onMounted(async () => {
  if (!import.meta.client) return

  // Purgar claves heredadas del formato anterior en localStorage
  try {
    localStorage.removeItem(LEGACY_DATA_KEY)
    localStorage.removeItem(LEGACY_TS_KEY)

    const stored = localStorage.getItem(STORAGE_DATA_KEY)
    const storedTs = localStorage.getItem(STORAGE_TS_KEY)
    const now = Date.now()

    if (stored && storedTs && now - parseInt(storedTs, 10) < CACHE_TTL_MS) {
      const parsed = JSON.parse(stored)
      if (isValidPayload(parsed)) {
        kernelData.value = parsed
        return
      }
    }
  } catch {
    // Continuar hacia consulta de /kernel-releases.json
  }

  try {
    const res = await $fetch<KernelState>('/kernel-releases.json', {
      responseType: 'json',
      headers: { Accept: 'application/json' },
    })

    if (isValidPayload(res)) {
      persistKernelState({
        mainline: res.mainline || null,
        stable: res.stable || null,
        lts: Array.isArray(res.lts) ? res.lts.filter(Boolean) : [],
        latest_check: res.latest_check || new Date().toISOString(),
      })
      return
    }
  } catch {
    // Si el artefacto local aún no ha sido poblado por cron, intentar fallback directo a kernel.org
  }

  try {
    const remote = await $fetch<any>('https://www.kernel.org/releases.json', {
      responseType: 'json',
      headers: { Accept: 'application/json' },
    })
    const parsedDirect = parseDirectKernelOrgJson(remote)
    if (parsedDirect) {
      persistKernelState(parsedDirect)
    }
  } catch {
    // Sin datos verificados, mantener oculto sin inventar versiones
  }
})
</script>

<template>
  <div v-if="hasValidKernelData && kernelData" class="w-full">
    <aside
      class="max-w-7xl mx-auto px-4 py-2.5 rounded-2xl bg-slate-900 border border-slate-800/90 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs font-mono shadow-md"
      aria-label="Estado actual de versiones del Kernel Linux"
    >
      <div class="flex items-center gap-2 text-slate-300">
        <span class="font-bold text-white flex items-center gap-1.5">
          <svg class="w-4 h-4 text-orange-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z"/>
          </svg>
          Kernel Watcher:
        </span>
        <span class="text-slate-400 hidden lg:inline">Versiones oficiales activas en kernel.org</span>
      </div>

      <div class="flex flex-wrap items-center gap-2.5 text-[11px]">
        <span
          v-if="kernelData.mainline"
          class="px-2.5 py-1 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300"
        >
          Mainline: <strong class="font-bold text-amber-200">{{ kernelData.mainline }}</strong>
        </span>

        <span
          v-if="kernelData.stable"
          class="px-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300"
        >
          Stable: <strong class="font-bold text-emerald-200">{{ kernelData.stable }}</strong>
        </span>

        <span
          v-if="kernelData.lts && kernelData.lts.length > 0"
          class="px-2.5 py-1 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-300"
        >
          LTS: <strong class="font-bold text-blue-200">{{ kernelData.lts.join(' · ') }}</strong>
        </span>

        <a
          href="https://www.kernel.org"
          target="_blank"
          rel="noopener noreferrer"
          class="text-slate-300 hover:text-white text-[10px] underline ml-1 font-sans transition-colors"
          aria-label="Consultar árbol de versiones en kernel.org (abre en nueva pestaña)"
        >
          kernel.org ↗
        </a>
      </div>
    </aside>
  </div>
</template>
