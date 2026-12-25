import { describe, expect, it } from 'vitest'

import { getAuthTrustedOrigins, getTrustedOrigin } from '../origin'

describe('auth origin policy', () => {
  it('collects public, first-party, loopback, and request origins', () => {
    const request = new Request('http://localhost/api/auth/sign-in/social', {
      headers: { origin: 'http://localhost:5173' },
    })

    expect(getAuthTrustedOrigins({
      PUBLIC_URL: 'https://api.wow-companion.test',
      ADDITIONAL_TRUSTED_ORIGINS: ['https://accounts.wow-companion.test'],
    }, request)).toEqual([
      'https://api.wow-companion.test',
      'https://appleid.apple.com',
      'https://accounts.wow-companion.test',
      'http://localhost:*',
      'http://127.0.0.1:*',
      'http://localhost:5173',
    ])
  })

  it('includes explicit development origins without trusting native callback schemes', () => {
    const origins = getAuthTrustedOrigins({
      PUBLIC_URL: 'https://api.wow-companion.test',
      ADDITIONAL_TRUSTED_ORIGINS: ['https://10.0.0.129:5273'],
    })

    expect(origins).toContain('https://10.0.0.129:5273')
    expect(getTrustedOrigin('capacitor://localhost')).toBe('capacitor://localhost')
    expect(origins).not.toContain('capacitor://localhost')
    expect(origins).not.toContain('ai.wow.companion://links')
  })

  it('requires an explicit origin for external email callbacks', () => {
    expect(getTrustedOrigin('https://accounts.wow-companion.test')).toBe('')
    expect(getAuthTrustedOrigins({
      PUBLIC_URL: 'https://api.wow-companion.test',
      ADDITIONAL_TRUSTED_ORIGINS: ['https://accounts.wow-companion.test'],
    })).toContain('https://accounts.wow-companion.test')
  })
})
