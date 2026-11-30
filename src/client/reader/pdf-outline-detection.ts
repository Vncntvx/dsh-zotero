export interface PdfOutlineTextLine {
  readonly text: string
  readonly fontSize: number
  readonly fontName: string
}

export interface PdfOutlineTextPage {
  readonly pageIndex: number
  readonly lines: readonly PdfOutlineTextLine[]
}

export interface DetectedPdfOutlineEntry {
  readonly id: string
  readonly title: string
  readonly pageIndex: number
  readonly level: number
  readonly number?: string
}

const NUMBERED_HEADING = /^(\d+(?:\.\d+)*)(?:[.)])?\s+(.{2,120})$/
const COMMON_HEADING =
  /^(abstract|introduction|background|related work|method(?:s|ology)?|materials and methods|results|discussion|conclusion(?:s)?|acknowledg(?:e)?ments|references|bibliography|appendix(?:\s+[A-Z0-9]+)?)$/i

function isMostlyUppercase(value: string) {
  const letters = value.match(/[A-Za-z]/g) ?? []
  if (letters.length < 4) return false
  const uppercase = letters.filter((letter) => letter === letter.toUpperCase()).length
  return uppercase / letters.length >= 0.75
}

function headingOf(line: PdfOutlineTextLine, largerThanBody: boolean) {
  const text = line.text.replace(/\s+/g, ' ').trim()
  if (!text || text.length > 128) return
  const numbered = NUMBERED_HEADING.exec(text)
  const title = numbered?.[2]?.trim() ?? text
  if (title.length < 3 || /^[\d\W]+$/.test(title)) return
  const fontEmphasis = /bold|black|heavy|demi|semibold/i.test(line.fontName)
  const numberedAndEmphasized =
    Boolean(numbered) && (fontEmphasis || largerThanBody || isMostlyUppercase(title))
  const namedSection =
    COMMON_HEADING.test(title) && (fontEmphasis || largerThanBody || isMostlyUppercase(title))
  if (!numberedAndEmphasized && !namedSection) return
  return {
    title,
    number: numbered?.[1],
    level: numbered ? Math.min(5, numbered[1]!.split('.').length - 1) : 0,
  }
}

/** Build a conservative, page-level outline from locally extracted PDF headings. */
export function detectPdfOutline(pages: readonly PdfOutlineTextPage[]) {
  const entries: DetectedPdfOutlineEntry[] = []
  const seen = new Set<string>()
  for (const page of pages) {
    const fontSizes = page.lines.map(({ fontSize }) => fontSize).sort((a, b) => a - b)
    const typicalFontSize = fontSizes[Math.floor(fontSizes.length / 2)] ?? 0
    for (const line of page.lines) {
      const heading = headingOf(
        line,
        typicalFontSize > 0 && line.fontSize >= typicalFontSize * 1.12,
      )
      if (!heading) continue
      const key = `${page.pageIndex}:${heading.title.toLocaleLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      entries.push({
        id: `detected-${page.pageIndex}-${entries.length}`,
        title: heading.title,
        pageIndex: page.pageIndex,
        level: heading.level,
        ...(heading.number ? { number: heading.number } : {}),
      })
    }
  }
  return entries
}
