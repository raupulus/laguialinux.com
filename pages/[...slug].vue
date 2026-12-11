<script setup lang="ts">
/**
 * pages/[...slug].vue
 * Interceptor universal de rutas heredadas de WordPress (en despliegue estático Nginx vía /200.html)
 * y emisión de error 404 real cuando la ruta no existe.
 * La Guía Linux
 * Licencia: GNU AGPLv3
 */

import { resolveLegacyRedirect } from '~/utils/legacyRedirects'

const route = useRoute()

const legacyDestination = resolveLegacyRedirect(route.path, route.query as Record<string, any>, {
  fallbackUnknownRootToSearch: false,
})

if (legacyDestination && legacyDestination !== route.fullPath) {
  await navigateTo(legacyDestination, { redirectCode: 301, replace: true })
} else {
  throw createError({
    statusCode: 404,
    statusMessage: `La ruta "${route.path}" no existe en el sistema.`,
    fatal: true,
  })
}
</script>

<template>
  <div></div>
</template>
