import { describe, expect, it } from 'vitest'

import { buildAuthUiRedirectUrl, buildAuthUiUrl } from '../routes'

describe('auth UI URL helpers', () => {
  it('builds auth UI URLs under the configured auth base path', () => {
    expect(buildAuthUiUrl('https://accounts.wow-companion.test/ui', '/sign-in', '?client_id=web')).toBe(
      'https://accounts.wow-companion.test/ui/sign-in?client_id=web',
    )
  })

  it('maps server /auth requests to the standalone auth UI while preserving queries', () => {
    expect(buildAuthUiRedirectUrl(
      'https://accounts.wow-companion.test/ui/',
      'https://api.wow-companion.test/auth/verify-email?verified=true',
    )).toBe('https://accounts.wow-companion.test/ui/verify-email?verified=true')
  })

  it('adds the API server origin for standalone auth UI cross-environment redirects', () => {
    expect(buildAuthUiRedirectUrl(
      'https://auth-preview.example/ui/',
      'https://api-dev.wow-companion.test/auth/sign-in?client_id=wow-companion-stage-web&api_server_url=https%3A%2F%2Fevil.example',
      'https://api-dev.wow-companion.test/api/auth',
    )).toBe(
      'https://auth-preview.example/ui/sign-in?client_id=wow-companion-stage-web&api_server_url=https%3A%2F%2Fapi-dev.wow-companion.test',
    )
  })

  it('keeps the configured sign-in UI for a development server', () => {
    expect(buildAuthUiRedirectUrl(
      'https://accounts.wow-companion.test/ui',
      'https://api-dev.wow-companion.test/auth/sign-in?client_id=wow-companion-stage-web',
      'https://api-dev.wow-companion.test',
    )).toBe(
      'https://accounts.wow-companion.test/ui/sign-in?client_id=wow-companion-stage-web&api_server_url=https%3A%2F%2Fapi-dev.wow-companion.test',
    )
  })

  it('routes local sign-in to the local UI', () => {
    expect(buildAuthUiRedirectUrl(
      'http://localhost:5174/ui',
      'http://localhost:6112/auth/sign-in',
      'http://localhost:6112',
    )).toBe('http://localhost:5174/ui/sign-in?api_server_url=http%3A%2F%2Flocalhost%3A6112')
  })
})
