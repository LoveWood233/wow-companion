import { createPinia, setActivePinia } from 'pinia'
import { expect, it, vi } from 'vitest'

import { DISPLAY_MODEL_SYNC_FLAG } from '../libs/feature-flags'
import { useFeatureFlagsStore } from './feature-flags'

it('keeps local preferences available without requesting a remote policy for a local catalog', async () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  try {
    const store = useFeatureFlagsStore()
    store.setPreference(DISPLAY_MODEL_SYNC_FLAG.key, true)
    await store.refresh()
    expect(store.isEnabled(DISPLAY_MODEL_SYNC_FLAG.key)).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
    expect(store.loading).toBe(false)
    expect(store.error).toBeUndefined()
  }
  finally {
    fetch.mockRestore()
  }
})
