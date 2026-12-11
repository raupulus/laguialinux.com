import type { BlocksType, BlockType } from '~/types/BlocksType'

/**
 * Utilidades de normalización y extracción de contenidos Editor.js, Markdown y HTML (API V2)
 * La Guía Linux & raupulus.dev
 * Licencia: GNU AGPLv3
 */

function escapeHtmlEntities(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

/**
 * Decodifica entidades HTML numéricas/nombradas y elimina caracteres de control/espacios
 * para detectar esquemas peligrosos ofuscados (p. ej. `&#106;avascript:` o `java&#x09;script:`).
 */
function normalizeUrlForSchemeCheck(rawValue: string): string {
  return rawValue
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const cp = parseInt(hex, 16)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    })
    .replace(/&#(\d+);?/g, (_, dec) => {
      const cp = parseInt(dec, 10)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;|&newline;/gi, '')
    .replace(/[\u0000-\u0020\u007f]+/g, '')
    .toLowerCase()
}

function isDangerousUriScheme(rawValue: string): boolean {
  const normalized = normalizeUrlForSchemeCheck(rawValue)
  return (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/html') ||
    normalized.startsWith('data:image/svg+xml')
  )
}

/**
 * Extrae de forma segura el ID de 11 caracteres de un vídeo de YouTube desde un ID directo o una URL.
 */
export function extractYouTubeVideoId(input: unknown): string {
  if (typeof input !== 'string') return ''
  const trimmed = input.trim()
  if (!trimmed) return ''
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed
  const match = trimmed.match(
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|v\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i
  )
  return match?.[1] || ''
}

/**
 * Sanitiza fragmentos HTML enriquecidos eliminando scripts (cerrados o truncados),
 * contenedores activos (`iframe`, `svg`, `math`, `style`, `object`, `embed`, `form`, `meta`, `base`, `link`),
 * manejadores inline `on*` (con o sin espacio previo, p. ej. `<img src=x/onerror=...>`)
 * y esquemas `javascript:`/`vbscript:`/`data:text/html` (con comillas, sin comillas o codificados con entidades).
 */
export function sanitizeRichHtml(html: string): string {
  if (!html || typeof html !== 'string') return ''

  const dangerousContainerTags = 'script|style|svg|math|iframe|object|embed|form|meta|base|link|applet|template'
  const pairedRe = new RegExp(`<(${dangerousContainerTags})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, 'gi')
  const openOrSelfClosingRe = new RegExp(`<(?:${dangerousContainerTags})\\b[^>]*\\/?>`, 'gi')
  const unclosedTailRe = new RegExp(`<(?:${dangerousContainerTags})\\b[^<]*$`, 'gi')

  let out = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(pairedRe, '')
    .replace(openOrSelfClosingRe, '')
    .replace(unclosedTailRe, '')

  // Limpiar atributos peligrosos dentro de cualquier etiqueta HTML restante
  out = out.replace(/<([a-zA-Z][a-zA-Z0-9:-]*)(\s[^<>]*|\/[^<>]*)>/g, (_fullTag, tagName: string, rawAttrs: string) => {
    let attrs = rawAttrs
      // Eliminar cualquier atributo on* (precedido por espacio, `/`, comillas, etc.) y srcdoc
      .replace(/(?:[\s/"'`])(?:on[a-z0-9_-]+|srcdoc)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi, (m) =>
        m.startsWith('"') || m.startsWith("'") ? `${m[0]} ` : ' '
      )

    // Validar href, src, xlink:href, action, formaction con o sin comillas y con entidades decodificadas
    attrs = attrs.replace(
      /(\b(?:href|src|xlink:href|action|formaction)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi,
      (attrMatch, prefix: string, dqVal?: string, sqVal?: string, uqVal?: string) => {
        const val = dqVal ?? sqVal ?? uqVal ?? ''
        if (isDangerousUriScheme(val)) {
          return `${prefix}"#"`
        }
        return attrMatch
      }
    )

    return `<${tagName}${attrs}>`
  })

  return out
}

/**
 * Formatea sintaxis inline de Markdown (código, negritas, cursivas y enlaces seguros) a HTML
 */
export function formatInlineMarkdown(text: string): string {
  if (!text) return ''
  let out = escapeHtmlEntities(text)

  // Código inline `cmd`
  out = out.replace(/`([^`]+)`/g, '<code class="font-mono text-emerald-300 bg-slate-900/90 px-1.5 py-0.5 rounded border border-slate-800 text-[0.9em]">$1</code>')
  // Imágenes inline ![alt](url)
  out = out.replace(
    /!\[([^\]]*)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)/g,
    '<img src="$2" alt="$1" loading="lazy" class="rounded-xl border border-slate-800 my-2 max-w-full h-auto" />'
  )
  // Enlaces [texto](url)
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]+|#[^\s)]+)\)/g,
    '<a href="$2" class="text-emerald-400 hover:underline font-medium">$1</a>'
  )
  // Negrita **texto**
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong class="text-white font-semibold">$1</strong>')
  // Cursiva *texto*
  out = out.replace(/(^|[\s(])\*([^*]+)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')

  return out
}

/**
 * Detecta si una cadena de texto plano corresponde a Markdown sin convertir a HTML
 */
export function looksLikeMarkdown(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  // Si empieza por etiqueta HTML estándar y no contiene fences ``` de markdown, tratar como HTML
  if (/^<(?:p|div|h[1-6]|ul|ol|table|pre|blockquote|section|article)\b/i.test(trimmed) && !trimmed.includes('```')) {
    return false
  }
  return (
    /```[\s\S]*?```/.test(trimmed) ||
    /^#{1,6}\s+\S/m.test(trimmed) ||
    /^\s*[-*+]\s+\S/m.test(trimmed) ||
    /^\s*\d+\.\s+\S/m.test(trimmed) ||
    /^\|.+\|$/m.test(trimmed)
  )
}

/**
 * Convierte contenido Markdown en bloques estructurados compatibles con ContentRenderer y TerminalBlock
 */
export function markdownToBlocks(md: string): BlocksType {
  const blocks: BlockType[] = []
  if (!md || typeof md !== 'string') return { blocks }

  const lines = md.replace(/\r\n/g, '\n').split('\n')
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    // 1. Bloque de código cercado ```lang ... ```
    const fenceMatch = trimmed.match(/^```([\w+-]*)\s*$/)
    if (fenceMatch) {
      const language = (fenceMatch[1] || 'bash').toLowerCase()
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++ // Saltar cierre ```
      const cleanCode = codeLines.join('\n').trim()
      blocks.push({
        id: `md-code-${blocks.length}`,
        type: 'code',
        data: {
          code: cleanCode,
          language,
          showlinenumbers: cleanCode.includes('\n'),
        },
      })
      continue
    }

    // 2. Separador horizontal --- / ***
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({
        id: `md-delim-${blocks.length}`,
        type: 'delimiter',
        data: {},
      })
      i++
      continue
    }

    // 3. Encabezados # .. ######
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/)
    if (headingMatch) {
      const rawLevel = headingMatch[1].length
      // En páginas con H1 propio, normalizamos H1 del cuerpo a nivel 2 para jerarquía WCAG limpia
      const level = rawLevel === 1 ? 2 : Math.min(4, rawLevel)
      blocks.push({
        id: `md-h-${blocks.length}`,
        type: 'header',
        data: {
          level,
          text: formatInlineMarkdown(headingMatch[2].trim()),
        },
      })
      i++
      continue
    }

    // 4. Tablas Markdown | col1 | col2 |
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.split('|').length > 2) {
      const tableRows: string[][] = []
      let hasHeaderSeparator = false
      while (i < lines.length) {
        const tLine = lines[i].trim()
        if (!tLine.startsWith('|') || !tLine.endsWith('|')) break
        const cells = tLine
          .slice(1, -1)
          .split('|')
          .map(c => c.trim())
        if (cells.every(c => /^:?-{2,}:?$/.test(c))) {
          hasHeaderSeparator = true
        } else {
          tableRows.push(cells.map(c => formatInlineMarkdown(c)))
        }
        i++
      }
      if (tableRows.length > 0) {
        blocks.push({
          id: `md-table-${blocks.length}`,
          type: 'table',
          data: {
            withHeadings: hasHeaderSeparator,
            content: tableRows,
          },
        })
      }
      continue
    }

    // 5. Citas > texto
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
        i++
      }
      blocks.push({
        id: `md-quote-${blocks.length}`,
        type: 'quote',
        data: {
          text: formatInlineMarkdown(quoteLines.join(' ')),
        },
      })
      continue
    }

    // 6. Listas desordenadas (-, *, +)
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(formatInlineMarkdown(lines[i].replace(/^\s*[-*+]\s+/, '').trim()))
        i++
      }
      blocks.push({
        id: `md-ul-${blocks.length}`,
        type: 'list',
        data: {
          style: 'unordered',
          items,
        },
      })
      continue
    }

    // 7. Listas ordenadas (1. texto)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(formatInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, '').trim()))
        i++
      }
      blocks.push({
        id: `md-ol-${blocks.length}`,
        type: 'list',
        data: {
          style: 'ordered',
          items,
        },
      })
      continue
    }

    // 8. Imagen standalone ![alt](url)
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)$/)
    if (imgMatch) {
      blocks.push({
        id: `md-img-${blocks.length}`,
        type: 'image',
        data: {
          url: imgMatch[2],
          caption: imgMatch[1] || '',
        },
      })
      i++
      continue
    }

    // 9. Párrafo (agrupa líneas consecutivas no especiales)
    const paraLines: string[] = []
    while (i < lines.length) {
      const pLine = lines[i].trim()
      if (
        !pLine ||
        pLine.startsWith('```') ||
        /^#{1,6}\s+/.test(pLine) ||
        /^[-*+]\s+/.test(pLine) ||
        /^\d+\.\s+/.test(pLine) ||
        pLine.startsWith('>') ||
        (pLine.startsWith('|') && pLine.endsWith('|'))
      ) {
        break
      }
      paraLines.push(pLine)
      i++
    }
    if (paraLines.length > 0) {
      blocks.push({
        id: `md-p-${blocks.length}`,
        type: 'paragraph',
        data: {
          text: formatInlineMarkdown(paraLines.join(' ')),
        },
      })
    } else {
      i++
    }
  }

  return { blocks }
}

/**
 * Convierte un HTML plano en bloques Editor.js estructurados
 * separando párrafos y bloques de código <pre><code>...</code></pre>
 */
export function htmlToBlocks(html: string): BlocksType {
  const blocks: BlockType[] = []
  if (!html || typeof html !== 'string') {
    return { blocks }
  }

  // Regex para identificar bloques <pre><code>...</code></pre>
  const preRegex = /<pre[^>]*>[\s\S]*?<code(?:\s+(?:data-language|class)="([^"]*)")?[^>]*>([\s\S]*?)<\/code>[\s\S]*?<\/pre>/gi
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = preRegex.exec(html)) !== null) {
    const matchIndex = match.index
    const beforeHtml = sanitizeRichHtml(html.substring(lastIndex, matchIndex).trim())
    if (beforeHtml) {
      blocks.push({
        id: `raw-${blocks.length}`,
        type: 'raw',
        data: { html: beforeHtml },
      })
    }

    const rawLang = (match[1] || 'bash').replace(/^language-/, '').trim() || 'bash'
    const rawCode = match[2] || ''
    const cleanCode = rawCode
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#039;/g, "'")
      .replace(/&amp;/g, '&')
      .trim()

    blocks.push({
      id: `code-${blocks.length}`,
      type: 'code',
      data: {
        code: cleanCode,
        language: rawLang,
        showlinenumbers: cleanCode.includes('\n'),
      },
    })

    lastIndex = matchIndex + match[0].length
  }

  const remainingHtml = sanitizeRichHtml(html.substring(lastIndex).trim())
  if (remainingHtml) {
    blocks.push({
      id: `raw-${blocks.length}`,
      type: 'raw',
      data: { html: remainingHtml },
    })
  }

  return { blocks }
}

/**
 * Normaliza el body de una página a un objeto estructurado de bloques Editor.js.
 * Compatible con:
 * 1. Objeto Editor.js { time, blocks: [...], version } de la API V2.
 * 2. Cadena JSON de Editor.js.
 * 3. Cadena Markdown nativa (con bloques de código, tablas, listas y encabezados).
 * 4. Cadena HTML tradicional.
 */
function sanitizeEditorJsBlocks(blocksObj: BlocksType): BlocksType {
  if (!blocksObj || !Array.isArray(blocksObj.blocks)) return { blocks: [] }
  return {
    ...blocksObj,
    blocks: blocksObj.blocks.map((block) => {
      if (!block || !block.data) return block
      const data: Record<string, any> = { ...block.data }
      if (typeof data.text === 'string') data.text = sanitizeRichHtml(data.text)
      if (typeof data.html === 'string') data.html = sanitizeRichHtml(data.html)
      if (typeof data.caption === 'string') data.caption = sanitizeRichHtml(data.caption)
      if (Array.isArray(data.items)) {
        data.items = data.items.map((it: any) =>
          typeof it === 'string'
            ? sanitizeRichHtml(it)
            : it && typeof it.content === 'string'
              ? { ...it, content: sanitizeRichHtml(it.content) }
              : it
        )
      }
      if (Array.isArray(data.content)) {
        data.content = data.content.map((row: any) =>
          Array.isArray(row)
            ? row.map((cell: any) => (typeof cell === 'string' ? sanitizeRichHtml(cell) : cell))
            : row
        )
      }
      return { ...block, data }
    }),
  }
}

export function normalizeContentBody(rawBody: unknown): BlocksType {
  if (!rawBody) {
    return { blocks: [] }
  }

  if (typeof rawBody === 'object' && rawBody !== null) {
    const obj = rawBody as any
    if (Array.isArray(obj.blocks)) {
      return sanitizeEditorJsBlocks(obj as BlocksType)
    }
  }

  if (typeof rawBody === 'string') {
    const trimmed = rawBody.trim()
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (parsed && Array.isArray(parsed.blocks)) {
          return sanitizeEditorJsBlocks(parsed as BlocksType)
        }
      } catch {
        // No es JSON válido
      }
    }
    if (looksLikeMarkdown(trimmed)) {
      return sanitizeEditorJsBlocks(markdownToBlocks(trimmed))
    }
    return htmlToBlocks(rawBody)
  }

  return { blocks: [] }
}

/**
 * Extrae EXCLUSIVAMENTE los comandos y líneas de código de los bloques técnicos del paso.
 */
export function extractCommandsFromContent(rawBody: unknown): string {
  if (!rawBody) return ''

  const blocksObj = normalizeContentBody(rawBody)
  const codeCommands: string[] = []

  const HEADER_WORDS = new Set([
    'comandos', 'comando', 'command', 'commands',
    'instrucción', 'instruccion', 'sintaxis', 'syntax',
    'parámetro', 'parametro', 'opción', 'opcion', 'opciones'
  ])

  for (const block of blocksObj.blocks) {
    if (block.type === 'code' && block.data?.code) {
      const codeStr = String(block.data.code).trim()
      if (codeStr) {
        codeCommands.push(codeStr)
      }
    } else if (block.type === 'table' && Array.isArray(block.data?.content)) {
      const rows = block.data.content as string[][]
      for (const row of rows) {
        if (!Array.isArray(row) || row.length === 0) continue
        const rawCol0 = String(row[0] || '').replace(/<[^>]+>/g, '').trim()
        if (!rawCol0) continue
        if (HEADER_WORDS.has(rawCol0.toLowerCase())) continue
        codeCommands.push(rawCol0)
      }
    }
  }

  return codeCommands.join('\n')
}
