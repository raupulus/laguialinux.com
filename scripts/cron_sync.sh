#!/usr/bin/env bash
set -euo pipefail

## ==============================================================================
## scripts/cron_sync.sh
## Sincronización periódica por Cron para AMBOS portales estáticos en Nginx
## (sin servidor Node.js activo en producción):
##   1) laguialinux.com      -> /var/www/public/www.laguialinux.com
##   2) news.laguialinux.com -> /var/www/public/www.news.laguialinux.com
##
## Modos de ejecución:
##   --fast (por defecto, recomendado cada 15-30 min en crontab):
##       Regenera de forma atómica (< 2s) sitemap.xml, feed.xml, {categoria}/feed.xml
##       y kernel-releases.json consultando la API V2 en vivo, sin recompilar bundles.
##
##   --full (recomendado 1 vez cada noche, p.ej. 03:15):
##       Ejecuta `pnpm generate` para ambos portales y conmuta symlinks de release
##       atómicos, dejando HTML estático prerenderizado con SEO/OpenGraph/JSON-LD
##       completo en disco para todas las páginas publicadas recientemente en la API.
##
## Ejemplo de crontab del usuario de despliegue (NO root):
##   */20 * * * * /ruta/al/repo/laguialinux.com/scripts/cron_sync.sh --fast >> /var/log/laguialinux/cron-fast.log 2>&1
##   15 3 * * *   /ruta/al/repo/laguialinux.com/scripts/cron_sync.sh --full >> /var/log/laguialinux/cron-full.log 2>&1
## ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

MODE="${1:---fast}"
API_BASE_URL="${NUXT_PUBLIC_API_BASE_URL:-${API_BASE_URL:-https://api.raupulus.dev/api/v2}}"
API_PLATFORM_SLUG="${NUXT_PUBLIC_API_PLATFORM_SLUG:-laguialinux}"
DEPLOY_BASE="${DEPLOY_BASE:-/var/www}"
GUIDES_PATHNAME="${GUIDES_PATHNAME:-www.laguialinux.com}"
NEWS_PATHNAME="${NEWS_PATHNAME:-www.news.laguialinux.com}"
SEO_INDEXING="${NUXT_PUBLIC_SEO_INDEXING:-true}"

LOCK_FILE="${TMPDIR:-/tmp}/laguialinux_cron_sync.lock"

## Evitar solapamientos si una ejecución anterior sigue en curso
if command -v flock >/dev/null 2>&1; then
    exec 9>"${LOCK_FILE}"
    if ! flock -n 9; then
        echo "[$(date -Iseconds)] Otra instancia de cron_sync.sh sigue en ejecución. Saliendo."
        exit 0
    fi
fi

cd "${REPO_ROOT}"

run_fast_sync() {
    local guides_dir="${DEPLOY_BASE}/public/${GUIDES_PATHNAME}"
    local news_dir="${DEPLOY_BASE}/public/${NEWS_PATHNAME}"
    if [[ ! -d "${news_dir}" ]] && [[ -d "${DEPLOY_BASE}/public/news.laguialinux.com" ]]; then
        news_dir="${DEPLOY_BASE}/public/news.laguialinux.com"
    fi

    echo "[$(date -Iseconds)] Iniciando sincronización rápida XML/JSON (--fast)..."

    if [[ -d "${guides_dir}" ]]; then
        node "${SCRIPT_DIR}/refresh_static_feeds.mjs" \
            --dir "${guides_dir}" \
            --platform "laguialinux" \
            --api-platform "${API_PLATFORM_SLUG}" \
            --domain "laguialinux.com" \
            --api "${API_BASE_URL}" \
            --no-kernel
    else
        echo "[$(date -Iseconds)] Aviso: ${guides_dir} no existe aún en este host."
    fi

    if [[ -d "${news_dir}" ]]; then
        node "${SCRIPT_DIR}/refresh_static_feeds.mjs" \
            --dir "${news_dir}" \
            --platform "news" \
            --api-platform "${API_PLATFORM_SLUG}" \
            --domain "news.laguialinux.com" \
            --api "${API_BASE_URL}"
    else
        echo "[$(date -Iseconds)] Aviso: ${news_dir} no existe aún en este host."
    fi

    echo "[$(date -Iseconds)] Sincronización rápida completada."
}

build_and_switch_portal() {
    local slug="$1"
    local domain="$2"
    local name="$3"
    local tagline="$4"
    local accent="$5"
    local tools="$6"
    local cve="$7"
    local kernel="$8"
    local pathname="$9"

    echo "[$(date -Iseconds)] Regenerando vistas estáticas SSG para ${domain} (${pathname})..."

    NODE_ENV=production \
    PATHNAME="${pathname}" \
    NUXT_PUBLIC_PLATFORM_SLUG="${slug}" \
    NUXT_PUBLIC_API_PLATFORM_SLUG="${API_PLATFORM_SLUG}" \
    NUXT_PUBLIC_PLATFORM_DOMAIN="${domain}" \
    NUXT_PUBLIC_PLATFORM_NAME="${name}" \
    NUXT_PUBLIC_PLATFORM_TAGLINE="${tagline}" \
    NUXT_PUBLIC_API_BASE_URL="${API_BASE_URL}" \
    NUXT_PUBLIC_SEO_INDEXING="${SEO_INDEXING}" \
    NUXT_PUBLIC_THEME_ACCENT="${accent}" \
    NUXT_PUBLIC_FEATURES_TOOLS="${tools}" \
    NUXT_PUBLIC_FEATURES_CVE_ALERTS="${cve}" \
    NUXT_PUBLIC_FEATURES_KERNEL_WATCHER="${kernel}" \
    bash "${SCRIPT_DIR}/generate_env.sh"

    DEPLOY_BASE="${DEPLOY_BASE}" PATHNAME="${pathname}" bash "${SCRIPT_DIR}/deploy.sh"
}

run_full_sync() {
    echo "[$(date -Iseconds)] Iniciando regeneración nocturna completa SSG (--full)..."

    build_and_switch_portal \
        "laguialinux" \
        "laguialinux.com" \
        "La Guía Linux" \
        "Portal de Guías, Tutoriales y Referencia Técnica de GNU/Linux" \
        "emerald" \
        "true" \
        "false" \
        "false" \
        "${GUIDES_PATHNAME}"

    build_and_switch_portal \
        "news" \
        "news.laguialinux.com" \
        "Noticias La Guía Linux" \
        "Actualidad, Distribuciones, Ciberseguridad y Open Source" \
        "orange" \
        "false" \
        "true" \
        "true" \
        "${NEWS_PATHNAME}"

    ## Asegurar que sitemap.xml, feeds y kernel-releases.json quedan al segundo
    run_fast_sync

    echo "[$(date -Iseconds)] Regeneración nocturna completa finalizada con éxito."
}

case "${MODE}" in
    --fast)
        run_fast_sync
        ;;
    --full)
        run_full_sync
        ;;
    *)
        echo "Uso: $0 [--fast | --full]" >&2
        exit 1
        ;;
esac
