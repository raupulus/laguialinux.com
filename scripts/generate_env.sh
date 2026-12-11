#!/usr/bin/env bash
set -euo pipefail

## ==============================================================================
## Script para generar el archivo .env de producción para GoCD / Cron
## Soporta ambos despliegues estáticos Nginx desde la misma base de código:
##   - laguialinux.com      (NUXT_PUBLIC_PLATFORM_SLUG=laguialinux -> .env.example.production)
##   - news.laguialinux.com (NUXT_PUBLIC_PLATFORM_SLUG=news        -> .env.news.example.production)
## ==============================================================================

WORKSCRIPT="$(pwd)"

## Comprobaciones iniciales
if [[ $(whoami) = 'root' ]]; then
    echo "❌ Error: No debes ejecutar este script como usuario root." >&2
    exit 1
fi

if [[ ! -f "${WORKSCRIPT}/package.json" ]] ||
   [[ ! -d "${WORKSCRIPT}/scripts" ]] ||
   [[ ! -f "${WORKSCRIPT}/scripts/functions.sh" ]]; then
    echo "❌ Error: Este script solo puede ser ejecutado desde la raíz del proyecto Nuxt." >&2
    exit 1
fi

## Detectar automáticamente si el despliegue corresponde al portal de Noticias (`news`)
IS_NEWS_TARGET="false"
if [[ "${NUXT_PUBLIC_PLATFORM_SLUG:-}" = "news" ]] ||
   [[ "${NUXT_PUBLIC_PLATFORM_DOMAIN:-}" = news.* ]] ||
   [[ "${PATHNAME:-}" = *news* ]]; then
    IS_NEWS_TARGET="true"
fi

if [[ "${IS_NEWS_TARGET}" = "true" ]]; then
    BASE_TEMPLATE="${WORKSCRIPT}/.env.news.example.production"
    if [[ ! -f "${BASE_TEMPLATE}" ]]; then
        BASE_TEMPLATE="${WORKSCRIPT}/.env.news.example"
    fi
    DEFAULT_PATHNAME="www.news.laguialinux.com"
    DEFAULT_SLUG="news"
    DEFAULT_DOMAIN="news.laguialinux.com"
    DEFAULT_NAME="Noticias La Guía Linux"
    DEFAULT_TAGLINE="Actualidad, Distribuciones, Ciberseguridad y Open Source"
    DEFAULT_ACCENT="orange"
    DEFAULT_TOOLS="false"
    DEFAULT_CVE="true"
    DEFAULT_KERNEL="true"
else
    BASE_TEMPLATE="${WORKSCRIPT}/.env.example.production"
    if [[ ! -f "${BASE_TEMPLATE}" ]]; then
        BASE_TEMPLATE="${WORKSCRIPT}/.env.example"
    fi
    DEFAULT_PATHNAME="www.laguialinux.com"
    DEFAULT_SLUG="laguialinux"
    DEFAULT_DOMAIN="laguialinux.com"
    DEFAULT_NAME="La Guía Linux"
    DEFAULT_TAGLINE="Portal de Guías, Tutoriales y Referencia Técnica de GNU/Linux"
    DEFAULT_ACCENT="emerald"
    DEFAULT_TOOLS="true"
    DEFAULT_CVE="false"
    DEFAULT_KERNEL="false"
fi

source "${WORKSCRIPT}/scripts/functions.sh"

echo "⚙️  Generando archivo .env a partir de ${BASE_TEMPLATE}..."

## Sobrescribir siempre para asegurar sincronización limpia con GoCD / Cron
cp "${BASE_TEMPLATE}" "${WORKSCRIPT}/.env"
chmod ug+rw "${WORKSCRIPT}/.env"

## 1. Variables de Entorno de Sistema / Build
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NODE_ENV' "${NODE_ENV:-production}"
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'PATHNAME' "${PATHNAME:-${DEFAULT_PATHNAME}}"

## 2. Variables de Identidad y Metadatos de la Plataforma
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_PLATFORM_SLUG' "${NUXT_PUBLIC_PLATFORM_SLUG:-${DEFAULT_SLUG}}"
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_API_PLATFORM_SLUG' "${NUXT_PUBLIC_API_PLATFORM_SLUG:-laguialinux}"
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_PLATFORM_DOMAIN' "${NUXT_PUBLIC_PLATFORM_DOMAIN:-${DEFAULT_DOMAIN}}"
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_PLATFORM_NAME' "${NUXT_PUBLIC_PLATFORM_NAME:-${DEFAULT_NAME}}"
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_PLATFORM_TAGLINE' "${NUXT_PUBLIC_PLATFORM_TAGLINE:-${DEFAULT_TAGLINE}}"

## 3. Endpoint de la API REST Backend e Indexación SEO
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_API_BASE_URL' "${NUXT_PUBLIC_API_BASE_URL:-https://api.raupulus.dev/api/v2}"
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_SEO_INDEXING' "${NUXT_PUBLIC_SEO_INDEXING:-true}"

## 4. Paleta Visual ('emerald' para Guías, 'orange' para Noticias)
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_THEME_ACCENT' "${NUXT_PUBLIC_THEME_ACCENT:-${DEFAULT_ACCENT}}"

## 5. Activación / Desactivación de Módulos Especializados
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_FEATURES_TOOLS' "${NUXT_PUBLIC_FEATURES_TOOLS:-${DEFAULT_TOOLS}}"
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_FEATURES_CVE_ALERTS' "${NUXT_PUBLIC_FEATURES_CVE_ALERTS:-${DEFAULT_CVE}}"
replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_FEATURES_KERNEL_WATCHER' "${NUXT_PUBLIC_FEATURES_KERNEL_WATCHER:-${DEFAULT_KERNEL}}"

## 6. Variables Opcionales (AdSense, Cloudflare Turnstile y Google reCAPTCHA)
if [[ -n "${NUXT_PUBLIC_ADSENSE_CLIENT_ID:-}" ]]; then
    replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_ADSENSE_CLIENT_ID' "${NUXT_PUBLIC_ADSENSE_CLIENT_ID}"
fi
if [[ -n "${NUXT_PUBLIC_TURNSTILE_SITE_KEY:-}" ]]; then
    replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_TURNSTILE_SITE_KEY' "${NUXT_PUBLIC_TURNSTILE_SITE_KEY}"
fi
if [[ -n "${NUXT_PUBLIC_RECAPTCHA_SITE_KEY:-}" ]]; then
    replace_or_add_var_in_file "${WORKSCRIPT}/.env" 'NUXT_PUBLIC_RECAPTCHA_SITE_KEY' "${NUXT_PUBLIC_RECAPTCHA_SITE_KEY}"
fi

echo "✅ Archivo .env generado exitosamente para [${NUXT_PUBLIC_PLATFORM_NAME:-${DEFAULT_NAME}}] (${PATHNAME:-${DEFAULT_PATHNAME}})."
