const names: Record<string, string> = {
  amp: '&',
  apos: '\'',
  gt: '>',
  hellip: '…',
  ldquo: '“',
  lt: '<',
  mdash: '—',
  nbsp: ' ',
  ndash: '–',
  quot: '"',
  rdquo: '”',
}

export function blueText(html: string) {
  return html.replace(/<[^>]+>/g, '').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (name[0] !== '#')
      return Object.hasOwn(names, name) ? names[name] : entity
    const code = name[1].toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
    return code >= 32 && code <= 0x10FFFF && (code < 0xD800 || code > 0xDFFF) ? String.fromCodePoint(code) : ' '
  }).replace(/\s+/g, ' ').trim()
}

export function blueParagraphs(html: string, startTag = /<div\s+class="detail"\s*>/i) {
  const start = startTag.exec(html)
  if (!start)
    throw new Error('Missing official article body')
  const body = html.slice(start.index + start[0].length).replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
  // Some patch notes contain nested tables and divs. Stop at the matching
  // closing tag so site navigation cannot become part of the summary.
  let depth = 1
  for (const match of body.matchAll(/<\/?div\b[^>]*>/gi)) {
    depth += match[0][1] === '/' ? -1 : 1
    if (depth === 0) {
      return body.slice(0, match.index).split(/<\/?(?:h[1-6]|div|li|ul|ol|hr|br|p|table|tr|td|th|blockquote)\b[^>]*>/gi).map(blueText).filter(Boolean)
    }
  }
  throw new Error('Incomplete official article body')
}
