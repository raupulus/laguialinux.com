/**
 * server/routes/kernel-releases.json.ts
 * Artefacto JSON estático prerenderizado en build (pnpm generate) y actualizado por cron en servidor
 * desde https://www.kernel.org/releases.json (cero servidor Node.js en producción, cero valores falsos).
 * Licencia: GNU AGPLv3
 * Autor: Raúl Caro Pastorino (https://raupulus.dev)
 */

import { defineEventHandler, setHeader } from 'h3'

export interface KernelReleaseItem {
  version: string
  moniker: 'mainline' | 'stable' | 'longterm' | 'linux-next' | string
  released?: { timestamp?: number; isodate?: string }
  iseol?: boolean
  gitweb?: string | null
}

export interface KernelStaticPayload {
  latest_check: string | null
  mainline: string | null
  stable: string | null
  lts: string[]
}

export default defineEventHandler(async (event): Promise<KernelStaticPayload> => {
  setHeader(event, 'Content-Type', 'application/json; charset=utf-8')
  setHeader(event, 'Cache-Control', 'public, max-age=3600')

  try {
    const data = await $fetch<{ releases?: KernelReleaseItem[] }>(
      'https://www.kernel.org/releases.json',
      {
        headers: {
          'User-Agent': 'LaGuiaLinux-News-KernelWatcher/2.0 (+https://news.laguialinux.com)',
          Accept: 'application/json',
        },
        timeout: 6000,
      }
    )

    const releases = Array.isArray(data?.releases) ? data.releases : []
    const mainline = releases.find((r) => r.moniker === 'mainline')?.version || null
    const stable = releases.find((r) => r.moniker === 'stable')?.version || null
    const lts = releases
      .filter((r) => r.moniker === 'longterm' && !r.iseol && r.version)
      .slice(0, 3)
      .map((r) => r.version)

    return {
      latest_check: new Date().toISOString(),
      mainline,
      stable,
      lts,
    }
  } catch {
    return {
      latest_check: null,
      mainline: null,
      stable: null,
      lts: [],
    }
  }
})
