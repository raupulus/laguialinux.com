#!/usr/bin/env node
/**
 * tests/production-audit.mjs
 * Suite de verificación integral de producción para La Guía Linux y Noticias La Guía Linux:
 *   1. Higiene estática del código, privacidad, accesibilidad WCAG (landmarks <main>) y ausencia de mocks/Apache2
 *   2. Tests unitarios reales sobre los módulos TypeScript de la aplicación (routing, parser Markdown/EditorJS/XSS, redirects, tools)
 *   3. Integración en vivo contra la API V2 local (http://localhost:8000/api/v2) y ejecución real del script de cron refresh_static_feeds.mjs
 *   4. Auditoría sobre el build estático SSG generado (.output/public) para laguialinux.com y news.laguialinux.com
 *
 * Licencia: GNU AGPLv3
 */

import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import {
  estimateReadingLabel,
  extractContentTags,
  extractPrimaryCategory,
  extractPrimarySubcategory,
  formatFileSize,
  isExternalHref,
  resolveCanonicalContentUrl,
  resolveContentHref,
  resolveContentKind,
  resolveContentPath,
} from '../utils/contentRouting.ts'
import {
  extractCommandsFromContent,
  extractYouTubeVideoId,
  normalizeContentBody,
  sanitizeRichHtml,
} from '../utils/contentParser.ts'
import { resolveLegacyRedirect } from '../utils/legacyRedirects.ts'
import {
  extractErrorStatus,
  getPreservedAsyncData,
  isConfirmedNotFoundError,
  isUnmodifiedEmptyResponse,
  purgePreservedAsyncData,
  rememberPreservedAsyncData,
  resolveAsyncDataErrorFallback,
  waitForHydrationComplete,
} from '../utils/asyncDataFallback.ts'
import { formatCommand, isDestructiveCommand } from '../utils/terminalGuard.ts'
import { formatDate, formatRelativeDate, formatYear } from '../utils/formatters.ts'
import {
  calculateChmod,
  evaluateDistroRecommendation,
  octalToMatrix,
  parseCronExpression,
  searchEquivalences,
} from '../utils/sysadminTools.ts'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')

const args = new Set(process.argv.slice(2))
const verifyBuildDir = (() => {
  const idx = process.argv.indexOf('--build-dir')
  if (idx !== -1 && process.argv[idx + 1]) return path.resolve(process.argv[idx + 1])
  const defaultDir = path.join(ROOT, '.output/public')
  return fs.existsSync(defaultDir) ? defaultDir : null
})()
const expectedPlatform = (() => {
  const idx = process.argv.indexOf('--expect-platform')
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : null
})()

let passed = 0
let failed = 0
const failures = []

function check(condition, label, detail = '') {
  if (condition) {
    passed++
    console.log(`  ✔ ${label}`)
  } else {
    failed++
    const msg = detail ? `${label} — ${detail}` : label
    failures.push(msg)
    console.error(`  ✘ ${msg}`)
  }
}

function walkFiles(targetPath, out = []) {
  const full = path.resolve(ROOT, targetPath)
  if (!fs.existsSync(full)) return out
  const st = fs.statSync(full)
  if (st.isDirectory()) {
    for (const entry of fs.readdirSync(full)) {
      walkFiles(path.join(full, entry), out)
    }
  } else {
    out.push(full)
  }
  return out
}

function validateXmlWellFormed(xmlContent) {
  try {
    execFileSync('xmllint', ['--noout', '-'], {
      input: xmlContent,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    return { valid: true, error: '' }
  } catch (err) {
    if (err.code === 'ENOENT') {
      // Fallback básico si xmllint no está instalado en el host
      const hasDecl = xmlContent.trim().startsWith('<?xml')
      return { valid: hasDecl, error: hasDecl ? '' : 'Missing XML declaration' }
    }
    return { valid: false, error: String(err.stderr || err.message) }
  }
}

async function runSuite1CodebaseHygiene() {
  console.log('\n▶ SUITE 1: Higiene de Código, Privacidad, Multi-Tenant y Landmarks WCAG')

  // 1.1 Ficheros obsoletos eliminados
  const mustNotExist = [
    'utils/sampleContentsData.ts',
    'utils/categoriesData.ts',
    'server/api/kernel-releases.get.ts',
    'public/.htaccess',
    'public/robots.txt',
  ]
  for (const rel of mustNotExist) {
    check(!fs.existsSync(path.join(ROOT, rel)), `Eliminado fichero obsoleto: ${rel}`)
  }

  // 1.2 Escaneo de código fuente sin mocks ni valores hardcodeados prohibidos
  const sourceTargets = [
    'pages',
    'components',
    'composables',
    'stores',
    'server',
    'utils',
    'layouts',
    'app.vue',
    'error.vue',
    'nuxt.config.ts',
  ]
  const sourceFiles = []
  for (const t of sourceTargets) walkFiles(t, sourceFiles)

  const forbiddenTerms = [
    'sampleContentsData',
    'categoriesData',
    'SAMPLE_GUIDES',
    'SAMPLE_NEWS',
    'SAMPLE_BLOG_POSTS',
    'SAMPLE_TAGS',
    'DEFAULT_CATEGORIES',
    'dQw4w9WgXcQ',
    'logo-badge.webp',
    'cover_news.webp',
    '/api/kernel-releases',
    '6.14-rc1',
    '6.13.2',
    'Kernel 6.12',
    'kernel 6.12',
    'CVE-2024-6387',
    'views_count || 1200',
    'mosquetero.web',
    "platform.value.slug === 'news' ? 2 : 1",
    'cf-turnstile-verified-local',
    'cf-turnstile-simulated-',
    'EVERGREEN_NEWS_TOPICS',
    'EVERGREEN_GUIDES_TOPICS',
  ]

  for (const term of forbiddenTerms) {
    const offenders = []
    for (const file of sourceFiles) {
      const content = fs.readFileSync(file, 'utf8')
      if (content.includes(term)) {
        offenders.push(path.relative(ROOT, file))
      }
    }
    check(
      offenders.length === 0,
      `Cero ocurrencias de "${term}" en código fuente`,
      offenders.join(', ')
    )
  }

  // 1.3 Cero referencias a Apache2 / .htaccess en scripts y deploy
  const opsFiles = [...walkFiles('scripts'), ...walkFiles('deploy')]
  const apacheOffenders = []
  for (const file of opsFiles) {
    const rel = path.relative(ROOT, file)
    if (rel.endsWith('README.md')) continue
    const content = fs.readFileSync(file, 'utf8')
    if (/apache2|\.htaccess/i.test(content)) {
      apacheOffenders.push(rel)
    }
  }
  check(
    apacheOffenders.length === 0,
    'Scripts de despliegue y plantillas Nginx libres de referencias a Apache2/.htaccess',
    apacheOffenders.join(', ')
  )

  // 1.4 Verificación estricta de correos públicos permitidos en todo el código y docs versionados
  const ALLOWED_EMAILS = new Set([
    'public@raupulus.dev',
    'public@laguialinux.com',
    'tu-correo@ejemplo.com',
    'tu-correo@servidor.com',
    'usuario@dominio.com',
    'test@ejemplo.com',
  ])
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g
  const unauthorizedEmails = []

  const privacyTargets = [
    ...sourceFiles,
    ...opsFiles,
    ...walkFiles('AGENTS.md'),
    ...walkFiles('README.md'),
    ...walkFiles('docs/info'),
    ...walkFiles('docs/deploys'),
  ]

  for (const file of privacyTargets) {
    const content = fs.readFileSync(file, 'utf8')
    const matches = content.match(emailRegex) || []
    for (const email of matches) {
      const lower = email.toLowerCase()
      // Excluir prompts simulados de terminal como terminal@laguialinux o sysadmin@laguialinux.com si existieran
      if (lower.startsWith('sysadmin@') || lower.startsWith('terminal@') || lower.startsWith('root@')) {
        continue
      }
      if (!ALLOWED_EMAILS.has(lower)) {
        unauthorizedEmails.push(`${path.relative(ROOT, file)} (${lower})`)
      }
    }
  }
  check(
    unauthorizedEmails.length === 0,
    'Privacidad estricta: solo aparecen correos públicos autorizados o placeholders genéricos',
    unauthorizedEmails.join(', ')
  )

  // 1.4b Higiene estricta de privacidad en tests/ (cero correos personales literales ni reconstrucciones por concatenación/join)
  const testFiles = walkFiles('tests')
  const personalDomainEmailRegex =
    /[a-zA-Z0-9._%+-]+@(?:gmail|hotmail|outlook|yahoo|icloud|protonmail)\.[a-zA-Z]{2,}/i
  const personalProviderTokenRegex = /\b(?:gmail|hotmail|outlook|yahoo|icloud|protonmail)\.com\b/i
  const quotedPersonalDomainRegex =
    /['"`]@?(?:gmail|hotmail|outlook|yahoo|icloud|protonmail)\.com['"`]/i
  const joinAtCallRegex = /\.join\(\s*['"`]@['"`]\s*\)/
  const testPrivacyOffenders = []

  for (const file of testFiles) {
    const rel = path.relative(ROOT, file)
    const content = fs.readFileSync(file, 'utf8')
    if (personalDomainEmailRegex.test(content)) {
      testPrivacyOffenders.push(`${rel} (literal personal domain email)`)
      continue
    }
    if (quotedPersonalDomainRegex.test(content)) {
      testPrivacyOffenders.push(`${rel} (quoted personal domain token)`)
      continue
    }
    if (joinAtCallRegex.test(content)) {
      testPrivacyOffenders.push(`${rel} (array join with @)`)
      continue
    }
    const lines = content.split(/\r?\n/)
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx]
      const hasHandle = /\braupulus\b/i.test(line)
      if (hasHandle && personalProviderTokenRegex.test(line)) {
        testPrivacyOffenders.push(`${rel}:${idx + 1} (author handle paired with personal mail domain)`)
        break
      }
    }
  }
  check(
    testPrivacyOffenders.length === 0,
    'Privacidad estricta en tests/: cero correos personales ni reconstrucciones por concatenación/join',
    testPrivacyOffenders.join(', ')
  )

  // 1.5 Landmarks WCAG: ningún archivo en pages/ ni components/ debe anidar <main>
  const nestedMainOffenders = []
  for (const file of [...walkFiles('pages'), ...walkFiles('components')]) {
    const content = fs.readFileSync(file, 'utf8')
    if (/<main[\s>]/i.test(content)) {
      nestedMainOffenders.push(path.relative(ROOT, file))
    }
  }
  check(
    nestedMainOffenders.length === 0,
    'Accesibilidad WCAG: cero etiquetas <main> anidadas en pages/ y components/',
    nestedMainOffenders.join(', ')
  )

  const defaultLayout = fs.readFileSync(path.join(ROOT, 'layouts/default.vue'), 'utf8')
  check(
    defaultLayout.includes('id="main-content"') && /\bskip-link\b/.test(defaultLayout),
    'Accesibilidad WCAG: layouts/default.vue incluye skip-link y <main id="main-content">'
  )

  // 1.6 Verificación de que todas las portadas/imágenes referenciadas en código existen en public/
  const assetRegex = /\/assets\/img\/[a-zA-Z0-9_/-]+\.(?:webp|png|svg|jpg|jpeg|ico)/g
  const missingAssets = []
  for (const file of sourceFiles) {
    const content = fs.readFileSync(file, 'utf8')
    const matches = content.match(assetRegex) || []
    for (const assetPath of matches) {
      const diskPath = path.join(ROOT, 'public', assetPath)
      if (!fs.existsSync(diskPath)) {
        missingAssets.push(`${path.relative(ROOT, file)} -> ${assetPath}`)
      }
    }
  }
  check(
    missingAssets.length === 0,
    'Integridad de activos: todas las imágenes /assets/img/* referenciadas existen en public/',
    missingAssets.join(', ')
  )

  // 1.7 Accesibilidad WCAG en tablas: toda etiqueta <th> en pages/ y components/ incluye scope=
  const thWithoutScope = []
  for (const file of [...walkFiles('pages'), ...walkFiles('components')]) {
    const content = fs.readFileSync(file, 'utf8')
    const thMatches = content.match(/<th\b[^>]*>/gi) || []
    for (const th of thMatches) {
      if (!/\bscope\s*=/i.test(th)) {
        thWithoutScope.push(`${path.relative(ROOT, file)}: ${th}`)
      }
    }
  }
  check(
    thWithoutScope.length === 0,
    'Accesibilidad WCAG: todas las cabeceras de tabla <th> declaran atributo scope',
    thWithoutScope.join(' | ')
  )

  // 1.8 .gitignore permite versionar .env.news.example.production
  const gitignoreContent = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')
  check(
    gitignoreContent.includes('!.env.news.example.production'),
    '.gitignore incluye !.env.news.example.production para pipelines GoCD de news'
  )

  // 1.9 Auditoría de configuraciones Nginx (rutas de symlink y preservación de cabeceras de seguridad)
  const nginxGuides = fs.readFileSync(path.join(ROOT, 'deploy/nginx/laguialinux.com.conf'), 'utf8')
  const nginxNews = fs.readFileSync(path.join(ROOT, 'deploy/nginx/news.laguialinux.com.conf'), 'utf8')
  check(
    nginxGuides.includes('root /var/www/public/www.laguialinux.com;') &&
      nginxNews.includes('root /var/www/public/www.news.laguialinux.com;'),
    'Nginx configs apuntan a los symlinks canónicos www.laguialinux.com y www.news.laguialinux.com'
  )

  for (const [confName, confText] of [
    ['laguialinux.com.conf', nginxGuides],
    ['news.laguialinux.com.conf', nginxNews],
  ]) {
    const locationBlocks = [...confText.matchAll(/location\s+[^{]+\{([\s\S]*?)\}/g)].map((m) => m[1])
    const insecureLocations = locationBlocks.filter(
      (blk) =>
        blk.includes('add_header ') &&
        (!blk.includes('Strict-Transport-Security') ||
          !blk.includes('X-Content-Type-Options') ||
          !blk.includes('X-Frame-Options') ||
          !blk.includes('Referrer-Policy'))
    )
    check(
      insecureLocations.length === 0,
      `Nginx ${confName} preserva las 4 cabeceras de seguridad en todo location con add_header`
    )
  }

  // 1.10 Pies obligatorios y ausencia de rutas locales personales en docs/
  const allDocFiles = walkFiles('docs').filter((f) => f.endsWith('.md'))
  const badFooterDocs = []
  const localPathLeakDocs = []
  for (const docFile of allDocFiles) {
    const text = fs.readFileSync(docFile, 'utf8').trimEnd()
    if (!/---\n> Creado: \d{4}-\d{2}-\d{2} · Última revisión: \d{4}-\d{2}-\d{2}$/.test(text)) {
      badFooterDocs.push(path.relative(ROOT, docFile))
    }
    if (/\/Users\/[a-zA-Z0-9_-]+\//.test(text) || /\/home\/[a-zA-Z0-9_-]+\/git\//.test(text)) {
      localPathLeakDocs.push(path.relative(ROOT, docFile))
    }
  }
  check(
    badFooterDocs.length === 0,
    'Documentación docs/: todos los archivos .md cumplen el pie obligatorio Creado / Última revisión',
    badFooterDocs.join(', ')
  )
  check(
    localPathLeakDocs.length === 0,
    'Privacidad en docs/: cero rutas locales personales filtradas en documentación',
    localPathLeakDocs.join(', ')
  )

  // 1.11 Cobertura de preservación resiliente de hidratación SSG en las 8 páginas dinámicas clave
  const requiredHydrationFallbackPages = [
    'pages/noticia/[slug].vue',
    'pages/guia/[slug]/index.vue',
    'pages/guia/[slug]/[page].vue',
    'pages/blog/[slug].vue',
    'pages/blog/index.vue',
    'pages/guias.vue',
    'pages/categoria/[slug].vue',
    'pages/etiqueta/[slug].vue',
  ]
  const missingHydrationFallbackPages = []
  for (const relPage of requiredHydrationFallbackPages) {
    const pageContent = fs.readFileSync(path.join(ROOT, relPage), 'utf8')
    if (
      !pageContent.includes('utils/asyncDataFallback') ||
      !pageContent.includes('resolveAsyncDataErrorFallback') ||
      !pageContent.includes('rememberPreservedAsyncData') ||
      !pageContent.includes('waitForHydrationComplete')
    ) {
      missingHydrationFallbackPages.push(relPage)
    }
  }
  check(
    missingHydrationFallbackPages.length === 0,
    'Resiliencia SSG en cliente: las 8 vistas dinámicas preservan datos hidratados ante errores transitorios (status !== 404)',
    missingHydrationFallbackPages.join(', ')
  )

  const requiredHomeHydrationComponents = [
    'components/home/HomeGuides.vue',
    'components/home/HomeNews.vue',
  ]
  const missingHomeHydration = []
  for (const relComp of requiredHomeHydrationComponents) {
    const compContent = fs.readFileSync(path.join(ROOT, relComp), 'utf8')
    if (
      !compContent.includes('getPreservedAsyncData') ||
      !compContent.includes('rememberPreservedAsyncData') ||
      !compContent.includes('waitForHydrationComplete')
    ) {
      missingHomeHydration.push(relComp)
    }
  }
  check(
    missingHomeHydration.length === 0,
    'Resiliencia SPA en portadas: HomeGuides y HomeNews preservan /_payload.json al navegar desde rutas de detalle',
    missingHomeHydration.join(', ')
  )

  // 1.12 Desacoplamiento NUXT_PUBLIC_API_PLATFORM_SLUG (evita 404s a /platforms/news/* en producción)
  const apiPlatformEnvTemplates = [
    '.env.example',
    '.env.example.production',
    '.env.news.example',
    '.env.news.example.production',
    '.env-guias.example',
    '.env-noticias.example',
  ]
  const missingApiPlatformInEnv = apiPlatformEnvTemplates.filter((rel) => {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    return !/NUXT_PUBLIC_API_PLATFORM_SLUG\s*=\s*["']?laguialinux["']?/.test(content)
  })
  check(
    missingApiPlatformInEnv.length === 0,
    'Plantillas .env*.example* declaran NUXT_PUBLIC_API_PLATFORM_SLUG=laguialinux para evitar 404 en /platforms/news/*',
    missingApiPlatformInEnv.join(', ')
  )

  const decoupledFiles = [
    'nuxt.config.ts',
    'composables/usePlatform.ts',
    'composables/useApiClient.ts',
    'server/routes/sitemap.xml.ts',
    'server/routes/feed.xml.ts',
    'server/routes/atom.xml.ts',
    'server/routes/[category]/feed.xml.ts',
    'scripts/refresh_static_feeds.mjs',
    'scripts/generate_env.sh',
    'scripts/cron_sync.sh',
  ]
  const missingDecoupling = decoupledFiles.filter((rel) => {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    return !content.includes('apiPlatformSlug') && !content.includes('NUXT_PUBLIC_API_PLATFORM_SLUG')
  })
  check(
    missingDecoupling.length === 0,
    'Desacoplamiento completo de plataforma API (apiPlatformSlug) en cliente, Nitro routes y scripts cron/env',
    missingDecoupling.join(', ')
  )

  // 1.13 Hidratación determinista en portadas (sin formatRelativeDate directo en SSR/hidratación inicial)
  const homeNewsSrc = fs.readFileSync(path.join(ROOT, 'components/home/HomeNews.vue'), 'utf8')
  const homeNewsTemplate = homeNewsSrc.split('<template>')[1] || ''
  check(
    !homeNewsTemplate.includes('formatRelativeDate(') && homeNewsSrc.includes('formatHydrationSafeDate'),
    'Hidratación SSR determinista: HomeNews.vue evita formatRelativeDate() directo en SSR/hidratación inicial'
  )
}

async function runSuite2UnitTests() {
  console.log('\n▶ SUITE 2: Tests Unitarios de Módulos Reales TypeScript')

  // 2.1b formatters.ts (determinismo timezone Europe/Madrid y relativo con referencia explícita)
  check(
    formatDate('2026-12-10T23:30:00Z') === '11 dic 2026',
    'formatDate fija zona horaria Europe/Madrid (determinista entre servidor UTC y navegador)'
  )
  check(
    formatYear('2026-12-31T23:30:00Z') === '2027',
    'formatYear fija zona horaria Europe/Madrid'
  )
  const fixedNow = Date.parse('2026-12-11T14:00:00Z')
  check(
    formatRelativeDate('2026-12-11T12:00:00Z', fixedNow) === 'Hace 2 horas',
    'formatRelativeDate calcula diferencias relativas de forma determinista'
  )

  // 2.1 contentRouting.ts
  const newsItem = { slug: 'kernel-linux-nuevo', type: { slug: 'news' } }
  const guideItem = { slug: 'configurar-nftables', type: { slug: 'guide' } }
  const blogItem = { slug: 'historia-debian', type: { slug: 'blog' } }

  check(resolveContentKind(newsItem) === 'news', 'resolveContentKind identifica news')
  check(resolveContentPath(blogItem) === '/blog/historia-debian', 'resolveContentPath resuelve /blog/{slug}')
  check(
    resolveCanonicalContentUrl(newsItem) === 'https://news.laguialinux.com/noticia/kernel-linux-nuevo',
    'resolveCanonicalContentUrl asigna news.laguialinux.com a noticias'
  )
  check(
    resolveCanonicalContentUrl(guideItem) === 'https://laguialinux.com/guia/configurar-nftables',
    'resolveCanonicalContentUrl asigna laguialinux.com a guías'
  )
  check(
    resolveContentHref(newsItem, 'laguialinux') === 'https://news.laguialinux.com/noticia/kernel-linux-nuevo',
    'resolveContentHref cruza dominio al enlazar noticia desde portal de guías'
  )
  check(
    resolveContentHref(newsItem, 'news') === '/noticia/kernel-linux-nuevo',
    'resolveContentHref mantiene ruta relativa al enlazar noticia dentro de news'
  )
  check(
    resolveContentHref(guideItem, 'news') === 'https://laguialinux.com/guia/configurar-nftables',
    'resolveContentHref cruza dominio al enlazar guía desde portal de noticias'
  )
  check(
    isExternalHref('https://news.laguialinux.com/noticia/x') === true &&
      isExternalHref('/guia/x') === false,
    'isExternalHref distingue rutas relativas y absolutas'
  )

  const taxedItem = {
    taxonomies: {
      categories: [
        { slug: 'secundaria', name: 'Secundaria', is_main: false },
        { slug: 'servidores', name: 'Servidores', is_main: true },
      ],
      subcategories: [{ slug: 'nginx', name: 'Nginx', parent: 'servidores', is_main: true }],
      tags: [{ slug: 'systemd', name: 'Systemd' }],
    },
  }
  check(
    extractPrimaryCategory(taxedItem)?.slug === 'servidores',
    'extractPrimaryCategory prioriza is_main en taxonomies.categories'
  )
  check(
    extractPrimarySubcategory(taxedItem)?.slug === 'nginx',
    'extractPrimarySubcategory extrae subcategoría principal'
  )
  check(
    extractContentTags(taxedItem).length === 1 && extractContentTags({}).length === 0,
    'extractContentTags maneja colecciones con y sin tags sin inventar valores'
  )
  check(
    formatFileSize(2048) === '2.0 KB' && formatFileSize(0) === '' && formatFileSize(null) === '',
    'formatFileSize formatea bytes y maneja bordes vacíos'
  )
  check(
    estimateReadingLabel({ pages_count: 4 }) === '4 pasos' &&
      estimateReadingLabel({ metadata: { reading_time_minutes: 7 } }) === '7 min',
    'estimateReadingLabel calcula tiempo o pasos reales'
  )

  // 2.2 contentParser.ts (Markdown, Editor.js, HTML y sanitización XSS)
  const sampleMarkdown = [
    '## Diagnóstico de red',
    '',
    'Ejecuta `ip a` en tu consola:',
    '',
    '```bash',
    '$ ip -br addr show',
    '$ ss -tulpn',
    '```',
    '',
    '| Puerto | Servicio |',
    '| --- | --- |',
    '| 22 | SSH |',
    '| 443 | HTTPS |',
    '',
    '- Verificar firewall',
    '- Comprobar DNS',
  ].join('\n')

  const mdBlocks = normalizeContentBody(sampleMarkdown).blocks
  check(
    mdBlocks.some((b) => b.type === 'header') &&
      mdBlocks.some((b) => b.type === 'code') &&
      mdBlocks.some((b) => b.type === 'table' && b.data.withHeadings === true) &&
      mdBlocks.some((b) => b.type === 'list'),
    'normalizeContentBody convierte Markdown real (cabeceras, bash, tablas GFM y listas) a bloques estructurados'
  )

  const extractedCmds = extractCommandsFromContent(sampleMarkdown)
  check(
    extractedCmds.includes('ip -br addr show') && !extractedCmds.includes('Diagnóstico de red'),
    'extractCommandsFromContent extrae únicamente comandos de bloques de código'
  )

  const xssHtml = '<p onclick="alert(1)">Hola <script>evil()</script><a href="javascript:alert(2)">link</a></p>'
  const sanitizedBlocks = normalizeContentBody(xssHtml).blocks
  const serializedSanitized = JSON.stringify(sanitizedBlocks)
  check(
    !serializedSanitized.includes('<script') &&
      !serializedSanitized.includes('onclick=') &&
      !serializedSanitized.includes('javascript:'),
    'normalizeContentBody neutraliza vectores XSS (<script>, onclick, javascript:)'
  )

  const advancedXss = [
    '<img src=x/onerror=alert(1)>',
    '<img src="x"onload=alert(1)>',
    '<a href=javascript:alert(1)>click</a>',
    '<a href="&#106;avascript:alert(1)">entity</a>',
    '<a href="java&#x09;script:alert(1)">tab</a>',
    '<svg onload=alert(1)><circle/></svg>',
    '<script src="https://evil.example/x.js">',
  ].join('')
  const cleanedAdvanced = sanitizeRichHtml(advancedXss)
  check(
    !/onerror\s*=/i.test(cleanedAdvanced) &&
      !/onload\s*=/i.test(cleanedAdvanced) &&
      !/javascript:/i.test(cleanedAdvanced) &&
      !/&#106;avascript/i.test(cleanedAdvanced) &&
      !/<svg\b/i.test(cleanedAdvanced) &&
      !/<script\b/i.test(cleanedAdvanced),
    'sanitizeRichHtml bloquea bypasses XSS avanzados (/onerror, unquoted javascript:, entidades HTML, <svg> y <script> truncado)'
  )

  check(
    extractYouTubeVideoId('https://www.youtube.com/watch?v=abcDEF123_-&t=10') === 'abcDEF123_-' &&
      extractYouTubeVideoId('https://youtu.be/xyz98765432') === 'xyz98765432' &&
      extractYouTubeVideoId('javascript:alert(1)') === '',
    'extractYouTubeVideoId extrae IDs válidos de 11 caracteres y rechaza cadenas inseguras'
  )

  check(
    normalizeContentBody('').blocks.length === 0 && normalizeContentBody(null).blocks.length === 0,
    'normalizeContentBody maneja entradas vacías o nulas sin excepción'
  )

  // 2.3 legacyRedirects.ts
  check(
    resolveLegacyRedirect('/', { p: 18 }) === '/guia/comandos-linux-gestionar-archivos-y-directorios',
    'resolveLegacyRedirect resuelve shortlinks ?p=ID de WordPress'
  )
  check(
    resolveLegacyRedirect('/category/redes/feed') === '/redes/feed.xml',
    'resolveLegacyRedirect redirige feeds antiguos de categoría a slugs reales de API V2'
  )
  check(
    resolveLegacyRedirect('/200.html') === null &&
      resolveLegacyRedirect('/404.html') === null &&
      resolveLegacyRedirect('/kernel-releases.json') === null &&
      resolveLegacyRedirect('/servidores/feed.xml') === null,
    'resolveLegacyRedirect nunca intercepta /200.html, /404.html, /kernel-releases.json ni /{cat}/feed.xml'
  )
  check(
    resolveLegacyRedirect('/ruta-inexistente-404-real', {}, { fallbackUnknownRootToSearch: false }) === null,
    'resolveLegacyRedirect permite emitir 404 real en rutas desconocidas evitando Soft-404'
  )

  // 2.4 terminalGuard.ts & sysadminTools.ts
  const danger = isDestructiveCommand('sudo dd if=/dev/zero of=/dev/sda bs=4M')
  check(danger.isDestructive === true, 'isDestructiveCommand detecta dd sobre dispositivos de bloque')
  check(
    formatCommand('$ apt update\n# apt upgrade', 'sudo') === 'sudo apt update\nsudo apt upgrade',
    'formatCommand limpia prompts y aplica prefijo sudo'
  )
  const chmod755 = calculateChmod(octalToMatrix('755'))
  check(
    chmod755.octal3 === '755' && chmod755.symbolic === '-rwxr-xr-x',
    'calculateChmod calcula permisos octales y simbólicos con precisión'
  )
  const cronRes = parseCronExpression('*/15 * * * *', '/usr/local/bin/sync.sh')
  check(
    cronRes.nextRuns.length === 5,
    'parseCronExpression proyecta próximas 5 ejecuciones válidas'
  )
  check(
    searchEquivalences('Photoshop', '').length > 0 &&
      Boolean(evaluateDistroRecommendation({ hardware: 'legacy', experience: 'novice', purpose: 'desktop', updateCycle: 'stable' }).primary),
    'Suite sysadminTools responde para equivalencias y recomendación de distribuciones'
  )

  // 2.5 Prueba real de scripts/generate_env.sh en directorio temporal aislado para AMBOS portales
  const envTmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lgl-genenv-test-'))
  try {
    await fsp.mkdir(path.join(envTmpDir, 'scripts'), { recursive: true })
    for (const rel of [
      'package.json',
      '.env.example.production',
      '.env.news.example.production',
      'scripts/functions.sh',
      'scripts/generate_env.sh',
    ]) {
      await fsp.copyFile(path.join(ROOT, rel), path.join(envTmpDir, rel))
    }

    execFileSync('bash', ['scripts/generate_env.sh'], {
      cwd: envTmpDir,
      env: { ...process.env, NUXT_PUBLIC_PLATFORM_SLUG: 'news' },
      stdio: 'pipe',
    })
    const generatedNewsEnv = await fsp.readFile(path.join(envTmpDir, '.env'), 'utf8')
    check(
      generatedNewsEnv.includes('PATHNAME="www.news.laguialinux.com"') &&
        generatedNewsEnv.includes('NUXT_PUBLIC_PLATFORM_SLUG="news"') &&
        generatedNewsEnv.includes('NUXT_PUBLIC_PLATFORM_DOMAIN="news.laguialinux.com"') &&
        generatedNewsEnv.includes('NUXT_PUBLIC_THEME_ACCENT="orange"') &&
        generatedNewsEnv.includes('NUXT_PUBLIC_FEATURES_TOOLS="false"') &&
        generatedNewsEnv.includes('NUXT_PUBLIC_FEATURES_CVE_ALERTS="true"'),
      'scripts/generate_env.sh selecciona automáticamente la plantilla y defaults de news.laguialinux.com'
    )

    execFileSync('bash', ['scripts/generate_env.sh'], {
      cwd: envTmpDir,
      env: { ...process.env, NUXT_PUBLIC_PLATFORM_SLUG: 'laguialinux' },
      stdio: 'pipe',
    })
    const generatedGuidesEnv = await fsp.readFile(path.join(envTmpDir, '.env'), 'utf8')
    check(
      generatedGuidesEnv.includes('PATHNAME="www.laguialinux.com"') &&
        generatedGuidesEnv.includes('NUXT_PUBLIC_PLATFORM_SLUG="laguialinux"') &&
        generatedGuidesEnv.includes('NUXT_PUBLIC_THEME_ACCENT="emerald"') &&
        generatedGuidesEnv.includes('NUXT_PUBLIC_FEATURES_TOOLS="true"'),
      'scripts/generate_env.sh genera correctamente el entorno de producción de laguialinux.com'
    )
  } finally {
    await fsp.rm(envTmpDir, { recursive: true, force: true })
  }

  // 2.6 Preservación resiliente de payloads hidratados (utils/asyncDataFallback.ts)
  const sampleHydratedArticle = { id: 42, slug: 'firewall-nftables', title: 'Guía de nftables' }
  const mockNuxtApp = {
    payload: {
      data: {
        'guide-detail-laguialinux-firewall-nftables': sampleHydratedArticle,
      },
    },
    static: {
      data: {
        'guide-detail-laguialinux-ssh-hardening': {
          id: 43,
          slug: 'ssh-hardening',
          title: 'Bastionado SSH',
        },
      },
    },
  }

  const corsNetworkErr = { status: 0, isNetworkError: true, message: 'TypeError: Failed to fetch' }
  const corsResolution = resolveAsyncDataErrorFallback(
    corsNetworkErr,
    mockNuxtApp,
    'guide-detail-laguialinux-firewall-nftables',
    (doc) => doc?.slug === 'firewall-nftables'
  )
  check(
    corsResolution.preserved === true &&
      corsResolution.notFound === false &&
      corsResolution.data?.slug === 'firewall-nftables',
    'resolveAsyncDataErrorFallback preserva payload hidratado ante fallo CORS/red (status 0)'
  )

  const server502Resolution = resolveAsyncDataErrorFallback(
    { status: 502, isNetworkError: false, message: 'Bad Gateway' },
    mockNuxtApp,
    'guide-detail-laguialinux-ssh-hardening',
    (doc) => doc?.slug === 'ssh-hardening'
  )
  check(
    server502Resolution.preserved === true &&
      server502Resolution.notFound === false &&
      server502Resolution.data?.slug === 'ssh-hardening',
    'resolveAsyncDataErrorFallback preserva static.data (_payload.json) ante error HTTP 502/5xx'
  )

  const rateLimit429Resolution = resolveAsyncDataErrorFallback(
    { statusCode: 429, isRateLimited: true },
    mockNuxtApp,
    'guide-detail-laguialinux-firewall-nftables',
    (doc) => doc?.slug === 'firewall-nftables'
  )
  check(
    extractErrorStatus({ statusCode: 429 }) === 429 &&
      rateLimit429Resolution.preserved === true &&
      rateLimit429Resolution.notFound === false,
    'resolveAsyncDataErrorFallback preserva estado hidratado ante rate limit HTTP 429'
  )

  const mismatchedSlugResolution = resolveAsyncDataErrorFallback(
    corsNetworkErr,
    mockNuxtApp,
    'guide-detail-laguialinux-firewall-nftables',
    (doc) => doc?.slug === 'otro-slug-distinto'
  )
  check(
    mismatchedSlugResolution.preserved === false &&
      mismatchedSlugResolution.notFound === false &&
      mismatchedSlugResolution.data === null,
    'resolveAsyncDataErrorFallback rechaza payloads con slug distinto evitando contaminación entre rutas'
  )

  check(
    isUnmodifiedEmptyResponse({ success: true, data: null, message: 'Sin modificaciones' }) === true &&
      isUnmodifiedEmptyResponse({ success: true, data: null, message: 'No encontrado' }) === false &&
      isConfirmedNotFoundError({ status: 404, isNetworkError: true }) === false &&
      isConfirmedNotFoundError({ status: 404, isNetworkError: false }) === true,
    'isUnmodifiedEmptyResponse e isConfirmedNotFoundError distinguen 304 vacío, error de red y 404 real'
  )

  const real404Resolution = resolveAsyncDataErrorFallback(
    { status: 404, isNetworkError: false, message: 'Recurso no encontrado.' },
    mockNuxtApp,
    'guide-detail-laguialinux-firewall-nftables',
    (doc) => doc?.slug === 'firewall-nftables'
  )
  check(
    real404Resolution.notFound === true &&
      real404Resolution.preserved === false &&
      real404Resolution.data === null &&
      getPreservedAsyncData(mockNuxtApp, 'guide-detail-laguialinux-firewall-nftables') === null,
    'resolveAsyncDataErrorFallback purga caché hidratada y señala 404 únicamente ante HTTP 404 confirmado'
  )

  purgePreservedAsyncData(mockNuxtApp, 'guide-detail-laguialinux-ssh-hardening')
  const unhydratedNetworkResolution = resolveAsyncDataErrorFallback(
    corsNetworkErr,
    mockNuxtApp,
    'guide-detail-laguialinux-ssh-hardening'
  )
  check(
    unhydratedNetworkResolution.preserved === false &&
      unhydratedNetworkResolution.notFound === false &&
      unhydratedNetworkResolution.data === null,
    'resolveAsyncDataErrorFallback devuelve notFound=false sin estado previo para mostrar UI de reintento sin falso 404'
  )

  // 2.6b Supervivencia frente a purgeCachedData de Nuxt 4 y espera post-hidratación
  const purgeTestApp = {
    isHydrating: true,
    hooks: {
      _cb: null,
      hookOnce(name, cb) {
        if (name === 'app:suspense:resolve') this._cb = cb
      },
    },
    payload: {
      data: {
        'blog-posts-catalog:laguialinux::': { data: [{ id: 1, slug: 'post-a' }] },
      },
    },
    static: { data: {} },
  }

  rememberPreservedAsyncData(
    purgeTestApp,
    'blog-posts-catalog:laguialinux::',
    purgeTestApp.payload.data['blog-posts-catalog:laguialinux::']
  )
  // Simular eliminación de payload.data[oldKey] por purgeCachedData al cambiar de filtro en cliente
  delete purgeTestApp.payload.data['blog-posts-catalog:laguialinux::']
  const afterPurgeResolution = resolveAsyncDataErrorFallback(
    corsNetworkErr,
    purgeTestApp,
    'blog-posts-catalog:laguialinux::',
    (r) => Array.isArray(r?.data) && r.data.length === 1
  )
  check(
    afterPurgeResolution.preserved === true &&
      afterPurgeResolution.data?.data?.[0]?.slug === 'post-a',
    'rememberPreservedAsyncData conserva payloads hidratados tras purgeCachedData al alternar filtros offline'
  )

  let hydrationWaitFinished = false
  const waitPromise = waitForHydrationComplete(purgeTestApp).then(() => {
    hydrationWaitFinished = true
  })
  const stillWaitingWhileHydrating = hydrationWaitFinished === false
  purgeTestApp.isHydrating = false
  purgeTestApp.hooks._cb?.()
  await waitPromise
  check(
    stillWaitingWhileHydrating && hydrationWaitFinished === true,
    'waitForHydrationComplete aguarda app:suspense:resolve antes de ejecutar refresh() en onMounted'
  )
}

async function fetchApiWithRetry(url, init = {}, attempt = 0) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), ...init })
  if (res.status === 429 && attempt < 2) {
    const retrySec = Math.min(65, Math.max(2, parseInt(res.headers.get('retry-after') || '10', 10) || 10))
    console.log(`  ⏳ Rate limit 429 temporal en API local; esperando ${retrySec + 1}s para continuar...`)
    await new Promise((r) => setTimeout(r, (retrySec + 1) * 1000))
    return await fetchApiWithRetry(url, init, attempt + 1)
  }
  return res
}

async function runSuite3LiveApiAndCronScript() {
  console.log('\n▶ SUITE 3: Integración en Vivo contra API V2 Local y Script Cron refresh_static_feeds.mjs')

  const apiBase = (process.env.TEST_API_BASE_URL || 'http://localhost:8000/api/v2').replace(/\/+$/, '')
  let apiReachable = false

  try {
    const res = await fetchApiWithRetry(`${apiBase}/platforms`)
    apiReachable = res.ok
  } catch {
    apiReachable = false
  }

  if (!apiReachable) {
    if (args.has('--require-live-api')) {
      check(false, `API V2 local accesible en ${apiBase}`, 'No responde')
    } else {
      console.log(`  ⚠ Aviso: API local no activa en ${apiBase}; omitiendo pruebas en vivo.`)
    }
    return
  }

  // 3.1 Plataformas y IDs dinámicos reales
  const platformsRes = await fetchApiWithRetry(`${apiBase}/platforms`).then((r) => r.json())
  const platformsList = Array.isArray(platformsRes?.data) ? platformsRes.data : []
  const guidesPlat = platformsList.find((p) => p.slug === 'laguialinux')
  const newsPlat = platformsList.find((p) => p.slug === 'news')

  check(
    Boolean(guidesPlat?.id) && Boolean(newsPlat?.id) && guidesPlat.id !== 1,
    `API V2 devuelve plataformas reales (laguialinux id=${guidesPlat?.id}, news id=${newsPlat?.id})`
  )

  // 3.2 Paginación > 100 items, ETag/304 y conversión Editor.js + taxonomías en detalle
  const listResp = await fetchApiWithRetry(`${apiBase}/platforms/laguialinux/contents?per_page=100&page=1`)
  const etag = listResp.headers.get('etag')
  const listJson = await listResp.json()

  check(
    Number(listJson?.meta?.total || 0) > 100 && Number(listJson?.meta?.last_page || 0) >= 2,
    `API V2 /platforms/laguialinux/contents pagina más de 100 contenidos (total=${listJson?.meta?.total})`
  )

  if (etag) {
    const cachedResp = await fetchApiWithRetry(`${apiBase}/platforms/laguialinux/contents?per_page=100&page=1`, {
      headers: { 'If-None-Match': etag },
    })
    check(
      cachedResp.status === 304,
      `Soporte condicional ETag -> HTTP 304 Not Modified verificado contra API real (${etag})`
    )
  }

  const sampleSlug = listJson?.data?.[0]?.slug
  if (sampleSlug) {
    const detailJson = await fetchApiWithRetry(
      `${apiBase}/platforms/laguialinux/contents/${sampleSlug}?include=pages,taxonomies,seo,metadata,files,related&format=editorjs`
    ).then((r) => r.json())
    const detail = detailJson?.data
    const blocks = normalizeContentBody(detail?.first_page?.body || detail?.pages?.[0]?.body).blocks
    const primaryCat = extractPrimaryCategory(detail)

    check(
      blocks.length > 0 && Boolean(primaryCat?.slug),
      `Detalle real "${sampleSlug}" devuelve bloques Editor.js (${blocks.length}) y categoría taxonómica (${primaryCat?.slug})`
    )
  }

  // 3.2b Verificación no destructiva del contrato FormRequest de POST /newsletter/subscriptions (privacy_accepted)
  if (guidesPlat?.id) {
    const nlProbeResp = await fetchApiWithRetry(`${apiBase}/newsletter/subscriptions`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: 'formato-invalido-probe',
        platform_id: guidesPlat.id,
        privacy_accepted: true,
      }),
    })
    const nlProbeJson = await nlProbeResp.json().catch(() => ({}))
    check(
      nlProbeResp.status === 422 &&
        Boolean(nlProbeJson?.errors?.email) &&
        !nlProbeJson?.errors?.privacy_accepted &&
        !nlProbeJson?.errors?.platform_id,
      'Contrato POST /newsletter/subscriptions acepta platform_id dinámico y privacy_accepted: true sin error 422 de privacidad'
    )
  }

  // 3.3 Ejecución real de scripts/refresh_static_feeds.mjs para AMBAS plataformas en directorios temporales
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'lgl-feeds-audit-'))
  try {
    const guidesTmp = path.join(tmpRoot, 'guides')
    const newsTmp = path.join(tmpRoot, 'news')

    execFileSync(
      process.execPath,
      [
        path.join(ROOT, 'scripts/refresh_static_feeds.mjs'),
        '--dir',
        guidesTmp,
        '--platform',
        'laguialinux',
        '--domain',
        'laguialinux.com',
        '--api',
        apiBase,
        '--no-kernel',
      ],
      { stdio: 'pipe' }
    )

    execFileSync(
      process.execPath,
      [
        path.join(ROOT, 'scripts/refresh_static_feeds.mjs'),
        '--out-dir',
        newsTmp,
        '--platform',
        'news',
        '--domain',
        'news.laguialinux.com',
        '--api',
        apiBase,
        '--no-kernel',
      ],
      { stdio: 'pipe' }
    )

    const guidesSitemap = await fsp.readFile(path.join(guidesTmp, 'sitemap.xml'), 'utf8')
    const guidesFeed = await fsp.readFile(path.join(guidesTmp, 'feed.xml'), 'utf8')
    const guidesAtom = await fsp.readFile(path.join(guidesTmp, 'atom.xml'), 'utf8')
    const newsSitemap = await fsp.readFile(path.join(newsTmp, 'sitemap.xml'), 'utf8')
    const newsFeed = await fsp.readFile(path.join(newsTmp, 'feed.xml'), 'utf8')
    const newsAtom = await fsp.readFile(path.join(newsTmp, 'atom.xml'), 'utf8')

    check(
      validateXmlWellFormed(guidesSitemap).valid &&
        validateXmlWellFormed(guidesFeed).valid &&
        validateXmlWellFormed(guidesAtom).valid &&
        guidesAtom.includes('http://www.w3.org/2005/Atom'),
      'Cron refresh_static_feeds.mjs genera sitemap.xml, feed.xml y atom.xml XML válidos para laguialinux.com'
    )
    check(
      validateXmlWellFormed(newsSitemap).valid &&
        validateXmlWellFormed(newsFeed).valid &&
        validateXmlWellFormed(newsAtom).valid &&
        newsAtom.includes('http://www.w3.org/2005/Atom'),
      'Cron refresh_static_feeds.mjs genera sitemap.xml, feed.xml y atom.xml XML válidos para news.laguialinux.com'
    )

    const guidesUrlMatches = guidesSitemap.match(/<loc>/g) || []
    check(
      guidesUrlMatches.length >= 120,
      `Sitemap de laguialinux.com incluye las >100 publicaciones paginadas sin truncar (${guidesUrlMatches.length} URLs)`
    )
    check(
      !guidesSitemap.includes('/noticia/') && !guidesSitemap.includes('news.laguialinux.com'),
      'Sitemap de laguialinux.com mantiene aislamiento canónico (cero URLs /noticia/ o de news)'
    )
    check(
      !guidesSitemap.includes('/categoria/arranque-servicios') &&
        guidesSitemap.includes('/categoria/administracion'),
      'Sitemap de laguialinux.com emite categorías raíz reales y excluye subcategorías huérfanas'
    )
    check(
      !newsSitemap.includes('/guia/') &&
        !newsSitemap.includes('/blog/') &&
        newsSitemap.includes('https://news.laguialinux.com/'),
      'Sitemap de news.laguialinux.com mantiene aislamiento canónico (cero URLs /guia/ o /blog/)'
    )
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true })
  }
}

async function runSuite4StaticBuildVerification() {
  if (!verifyBuildDir) return
  console.log(`\n▶ SUITE 4: Verificación del Build Estático SSG en ${verifyBuildDir}`)

  const requiredFiles = [
    'index.html',
    '200.html',
    '404.html',
    'robots.txt',
    'sitemap.xml',
    'feed.xml',
    'atom.xml',
    'kernel-releases.json',
    'contacto/index.html',
    'feeds/index.html',
    'aviso-legal/index.html',
    'privacidad/index.html',
    'cookies/index.html',
  ]

  for (const rel of requiredFiles) {
    const p = path.join(verifyBuildDir, rel)
    check(
      fs.existsSync(p) && fs.statSync(p).size > 0,
      `Artefacto estático presente y no vacío: ${rel}`
    )
  }

  check(
    !fs.existsSync(path.join(verifyBuildDir, '.htaccess')),
    'Build estático libre de ficheros .htaccess (Nginx puro)'
  )

  const robotsTxt = fs.readFileSync(path.join(verifyBuildDir, 'robots.txt'), 'utf8')
  check(
    robotsTxt.includes('Allow: /') &&
      robotsTxt.includes('Sitemap: https://') &&
      !robotsTxt.includes('Disallow: /\n'),
    'robots.txt de producción permite indexación y declara Sitemap absoluto'
  )

  const sitemapXml = fs.readFileSync(path.join(verifyBuildDir, 'sitemap.xml'), 'utf8')
  const feedXml = fs.readFileSync(path.join(verifyBuildDir, 'feed.xml'), 'utf8')
  const atomXml = fs.readFileSync(path.join(verifyBuildDir, 'atom.xml'), 'utf8')
  check(validateXmlWellFormed(sitemapXml).valid, 'sitemap.xml prerenderizado supera validación XML')
  check(validateXmlWellFormed(feedXml).valid, 'feed.xml prerenderizado supera validación XML')
  check(
    validateXmlWellFormed(atomXml).valid && atomXml.includes('http://www.w3.org/2005/Atom'),
    'atom.xml prerenderizado supera validación XML Atom 1.0'
  )

  const kernelJson = JSON.parse(
    fs.readFileSync(path.join(verifyBuildDir, 'kernel-releases.json'), 'utf8')
  )
  check(
    typeof kernelJson === 'object' &&
      'latest_check' in kernelJson &&
      Array.isArray(kernelJson.lts),
    'kernel-releases.json prerenderizado contiene esquema JSON válido compatible con KernelWatcherWidget'
  )

  const indexHtml = fs.readFileSync(path.join(verifyBuildDir, 'index.html'), 'utf8')
  check(
    !indexHtml.includes('noindex'),
    'index.html prerenderizado NO contiene bloqueo noindex cuando NUXT_PUBLIC_SEO_INDEXING=true'
  )
  check(
    indexHtml.includes('Código bajo GNU AGPLv3 · Contenidos bajo CC BY-SA 4.0'),
    'index.html prerenderizado incluye mención obligatoria de doble licencia'
  )
  check(
    indexHtml.includes('href="#main-content"'),
    'index.html prerenderizado incluye enlace de salto accesible (#main-content)'
  )
  check(
    indexHtml.includes('type="application/atom+xml"'),
    'index.html prerenderizado incluye enlace de autodescubrimiento Atom 1.0 (<link rel="alternate" type="application/atom+xml">)'
  )
  check(
    !indexHtml.includes('ID de cliente AdSense no configurado'),
    'index.html de producción oculta limpiamente AdSlot sin mostrar cajas de depuración cuando AdSense no está configurado'
  )

  const mainCount = (indexHtml.match(/<main[\s>]/gi) || []).length
  check(mainCount === 1, `index.html prerenderizado contiene exactamente 1 etiqueta <main> (encontradas: ${mainCount})`)

  // Validar JSON-LD en index.html
  const ldMatches = [...indexHtml.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)]
  check(ldMatches.length >= 1, `index.html incluye bloques JSON-LD estructurados (${ldMatches.length})`)
  for (const m of ldMatches) {
    let parsed = null
    try {
      parsed = JSON.parse(m[1])
    } catch {
      parsed = null
    }
    check(Boolean(parsed && parsed['@context']), 'Bloque JSON-LD prerenderizado es JSON válido')
  }

  if (expectedPlatform === 'laguialinux') {
    check(
      indexHtml.includes('rel="canonical" href="https://laguialinux.com/"'),
      'Build laguialinux tiene canonical https://laguialinux.com/'
    )
    check(
      (sitemapXml.match(/<loc>/g) || []).length >= 120,
      'Build laguialinux prerenderiza sitemap.xml con >120 URLs de la API'
    )
    check(
      fs.existsSync(path.join(verifyBuildDir, 'comandos/feed.xml')),
      'Build laguialinux prerenderiza canales RSS de categorías reales de la API (comandos/feed.xml)'
    )
    const sampleGuideHtmlPath = path.join(
      verifyBuildDir,
      'guia/comandos-indispensables-para-linux/index.html'
    )
    check(
      fs.existsSync(sampleGuideHtmlPath),
      'Build laguialinux prerenderiza HTML estático para guías reales de la API (guia/comandos-indispensables-para-linux/index.html)'
    )
    if (fs.existsSync(sampleGuideHtmlPath)) {
      const guideHtml = fs.readFileSync(sampleGuideHtmlPath, 'utf8')
      const guideMainCount = (guideHtml.match(/<main[\s>]/gi) || []).length
      check(
        guideMainCount === 1 &&
          guideHtml.includes('https://laguialinux.com/guia/comandos-indispensables-para-linux') &&
          guideHtml.includes('TechArticle') &&
          !guideHtml.includes('noindex'),
        'HTML prerenderizado de guía real contiene 1 solo <main>, canonical exacto, JSON-LD TechArticle y cero noindex'
      )
    }

    const sampleBlogHtmlPath = path.join(
      verifyBuildDir,
      'blog/test-api-v2-blog-backups-luks/index.html'
    )
    if (fs.existsSync(sampleBlogHtmlPath)) {
      const blogHtml = fs.readFileSync(sampleBlogHtmlPath, 'utf8')
      check(
        blogHtml.includes('https://laguialinux.com/blog/test-api-v2-blog-backups-luks') &&
          blogHtml.includes('i.ytimg.com/vi/'),
        'HTML prerenderizado de blog con metadata.youtube_video_id incluye fachada ligera YouTubeLite'
      )
    }
  } else if (expectedPlatform === 'news') {
    check(
      indexHtml.includes('rel="canonical" href="https://news.laguialinux.com/"'),
      'Build news tiene canonical https://news.laguialinux.com/'
    )
    check(
      robotsTxt.includes('Sitemap: https://news.laguialinux.com/sitemap.xml'),
      'Build news apunta robots.txt a https://news.laguialinux.com/sitemap.xml'
    )
    check(
      !sitemapXml.includes('https://laguialinux.com/'),
      'Build news no mezcla URLs de laguialinux.com en su sitemap.xml'
    )
    check(
      !indexHtml.includes('/noticia/test-api-v2-blog-') &&
        !indexHtml.includes('/noticia/debian-day-') &&
        !indexHtml.includes('/noticia/comandos-indispensables-'),
      'Portada prerenderizada de news.laguialinux.com NO filtra entradas de blog ni guías desde highlights'
    )
  }
}

async function main() {
  console.log('======================================================================')
  console.log('  LA GUÍA LINUX — AUDITORÍA AUTOMATIZADA DE PRODUCCIÓN Y API REAL')
  console.log('======================================================================')

  await runSuite1CodebaseHygiene()
  await runSuite2UnitTests()
  await runSuite3LiveApiAndCronScript()
  await runSuite4StaticBuildVerification()

  console.log('\n----------------------------------------------------------------------')
  console.log(`Total Aserciones : ${passed + failed}`)
  console.log(`Superadas        : ${passed}`)
  console.log(`Fallidas         : ${failed}`)
  console.log('----------------------------------------------------------------------')

  if (failed > 0) {
    console.error('\nFALLOS DETECTADOS:')
    for (const f of failures) console.error(`  • ${f}`)
    process.exit(1)
  } else {
    console.log('\nAUDITORÍA DE PRODUCCIÓN SUPERADA AL 100% ✨')
  }
}

main().catch((err) => {
  console.error('Error fatal ejecutando production-audit.mjs:', err)
  process.exit(1)
})
