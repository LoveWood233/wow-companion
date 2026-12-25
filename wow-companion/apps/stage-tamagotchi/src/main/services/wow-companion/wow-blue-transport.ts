import type { BlueRequest } from './wow-blue-source'

const maxBytes = 5 * 1024 * 1024

export function isBlueUrl(value: string) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port)
      return false
    switch (url.hostname) {
      case 'wow.blizzard.cn':
        return /^\/(?:news|forever|h5)\//.test(url.pathname)
      case 'us.forums.blizzard.com':
        return /^\/en\/wow\/(?:g\/blizzard-tracker\/|t\/)/.test(url.pathname)
      case 'worldofwarcraft.blizzard.com':
        return /^\/en-us\/news(?:\/|$)/.test(url.pathname)
      default:
        return false
    }
  }
  catch {
    return false
  }
}

export function createBlueGet(fetcher: (url: string, init: RequestInit) => Promise<Response>, parent: AbortSignal): BlueRequest['get'] {
  return async (url) => {
    if (!isBlueUrl(url))
      throw new Error('Invalid official URL')
    parent.throwIfAborted()
    const signal = AbortSignal.any([parent, AbortSignal.timeout(12000)])
    const response = await fetcher(url, { signal, redirect: 'error', credentials: 'omit', cache: 'no-store' })
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw new Error(`HTTP ${response.status}`)
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let size = 0
    let text = ''
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done)
          return text + decoder.decode()
        size += chunk.value.byteLength
        if (size > maxBytes) {
          await reader.cancel()
          throw new Error('Oversized official response')
        }
        text += decoder.decode(chunk.value, { stream: true })
      }
    }
    finally {
      reader.releaseLock()
    }
  }
}
