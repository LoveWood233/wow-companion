import { vi } from 'vitest'

const nativeFetch = globalThis.fetch

/** Load the bundled model and speech WASM without sending API requests outside the test. */
export function stubModuleFetch(mockFetch: typeof fetch) {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>((input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href)
    if (url.href.startsWith('data:application/wasm')
      || (url.origin === location.origin && /\.(?:zip|wasm)$/.test(url.pathname))) {
      return nativeFetch(input, init)
    }
    return mockFetch(input, init)
  }))
}
