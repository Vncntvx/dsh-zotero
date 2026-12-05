/**
 * Return a fresh string that shares no backing storage with `text`.
 *
 * V8 slices (`slice`/`substring`/`trim`) keep the parent string's characters
 * alive as long as the excerpt lives; the engine flattens a sliced string into
 * a standalone copy only after enough characters are consumed. An excerpt that
 * enters durable state — a session's tool/result meta, a projection
 * checkpoint, a storage record — would otherwise pin its full-length parent
 * (an entire fulltext body, a whole page's evidence text) for the session's
 * lifetime. The UTF-16 code-unit round-trip yields a standalone string: paired
 * surrogates survive byte-identical, a lone surrogate cannot survive the
 * round-trip and decodes to U+FFFD.
 */
export function detachUtf16(text: string): string {
  if (text.length === 0) return ''
  const parts: string[] = []
  const chunkSize = 8_192
  const decoder = new TextDecoder('utf-16le')
  for (let offset = 0; offset < text.length;) {
    let end = Math.min(text.length, offset + chunkSize)
    if (
      end < text.length &&
      text.charCodeAt(end - 1) >= 0xd800 &&
      text.charCodeAt(end - 1) <= 0xdbff &&
      text.charCodeAt(end) >= 0xdc00 &&
      text.charCodeAt(end) <= 0xdfff
    )
      end -= 1
    const codeUnits = new Uint16Array(end - offset)
    for (let index = offset; index < end; index += 1)
      codeUnits[index - offset] = text.charCodeAt(index)
    parts.push(decoder.decode(codeUnits))
    offset = end
  }
  return parts.join('')
}

/**
 * Returns the longest prefix up to `limit` UTF-16 code units without splitting
 * a surrogate pair at the end. Lone surrogates elsewhere remain unchanged.
 */
export function clipUtf16Prefix(text: string, limit: number): string {
  const end = Math.max(0, Math.min(limit, text.length))
  const last = text.charCodeAt(end - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end)
}
