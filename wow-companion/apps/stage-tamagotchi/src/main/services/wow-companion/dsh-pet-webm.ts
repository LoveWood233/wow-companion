import type { Buffer } from 'node:buffer'

import { openAsBlob } from 'node:fs'

export interface ClassAnimationFile {
  path: string
  size: number
  modifiedAt: number
}

interface Element {
  id: number
  start: number
  end: number
}

/** EBML uses the first set bit to encode the number of bytes in an ID or size. */
function elementAt(data: Buffer, offset: number): Element | undefined {
  const idLength = Math.clz32(data[offset]) - 23
  if (idLength > 4 || offset + idLength >= data.length)
    return
  const sizeOffset = offset + idLength
  const sizeLength = Math.clz32(data[sizeOffset]) - 23
  const start = sizeOffset + sizeLength
  if (sizeLength > 8 || start > data.length)
    return
  let size = data[sizeOffset] & (0xFF >> sizeLength)
  for (let i = sizeOffset + 1; i < start; i++)
    size = size * 256 + data[i]
  return { id: data.readUIntBE(offset, idLength), start, end: start + size }
}

function child(data: Buffer, parent: Element, id: number): Element | undefined {
  let offset = parent.start
  while (offset < parent.end) {
    const node = elementAt(data, offset)
    if (!node || node.end > parent.end)
      return
    if (node.id === id)
      return node
    offset = node.end
  }
}

/** The distributed clips use a finalized WebM segment and put their single video track before the first cluster. */
export function isClassWebm(header: Buffer, size: number): boolean {
  const ebml = elementAt(header, 0)
  if (ebml?.id !== 0x1A45DFA3)
    return false
  const docType = child(header, ebml, 0x4282)
  if (!docType || header.toString('ascii', docType.start, docType.end) !== 'webm')
    return false
  const segment = elementAt(header, ebml.end)
  if (segment?.id !== 0x18538067 || segment.end !== size)
    return false
  const tracks = child(header, segment, 0x1654AE6B)
  const track = tracks && child(header, tracks, 0xAE)
  const codec = track && child(header, track, 0x86)
  const video = track && child(header, track, 0xE0)
  const alpha = video && child(header, video, 0x53C0)
  return !!codec && header.toString('ascii', codec.start, codec.end) === 'V_VP9'
    && !!alpha && alpha.end === alpha.start + 1 && header[alpha.start] === 1
}

/** Chromium requests individual byte ranges when loading or seeking a video from the custom scheme. */
export async function serveClassWebm(file: ClassAnimationFile, request: Request): Promise<Response> {
  const lastModified = new Date(file.modifiedAt).toUTCString()
  const headers = new Headers({
    'Content-Type': 'video/webm',
    'Content-Length': String(file.size),
    'Accept-Ranges': 'bytes',
    'Last-Modified': lastModified,
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  })
  if (request.method === 'HEAD')
    return new Response(null, { headers })

  const ifRange = request.headers.get('If-Range')
  const range = request.headers.get('Range')?.trim()
  const bytes = (!ifRange || ifRange === lastModified) && range?.match(/^bytes=(\d*)-(\d*)$/i)
  let start = 0
  let end = file.size - 1
  if (bytes && (bytes[1] || bytes[2])) {
    if (bytes[1]) {
      start = Number(bytes[1])
      if (bytes[2])
        end = Math.min(Number(bytes[2]), end)
    }
    else {
      start = Math.max(0, file.size - Number(bytes[2]))
    }
    if (start > end) {
      headers.set('Content-Range', `bytes */${file.size}`)
      headers.set('Content-Length', '0')
      return new Response(null, { status: 416, headers })
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${file.size}`)
    headers.set('Content-Length', String(end - start + 1))
  }
  const video = await openAsBlob(file.path)
  return new Response(video.slice(start, end + 1), { status: headers.has('Content-Range') ? 206 : 200, headers })
}
