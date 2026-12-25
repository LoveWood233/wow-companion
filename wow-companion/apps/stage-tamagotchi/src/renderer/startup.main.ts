import { errorMessageFrom } from '@moeru/std'

import { i18n } from './modules/i18n'

/**
 * Maintenance uses the normal document and storage origin without starting application owners.
 *
 * Call stack:
 * index.html
 *   -> startup.main
 *     -> backup.main (maintenance) or main (normal application)
 */
async function start() {
  if (new URLSearchParams(location.search).get('wow-backup') === '1')
    await import('./backup.main')
  else
    await import('./main')
}

void start().catch((error: unknown) => {
  console.error(error)
  const element = document.createElement('p')
  element.setAttribute('role', 'alert')
  element.style.whiteSpace = 'pre-wrap'
  element.textContent = `${i18n.global.t('wow-companion.failed')}\n\n${errorMessageFrom(error) ?? String(error)}`
  document.getElementById('app')?.replaceChildren(element)
  document.body.style.cssText = 'margin:0;padding:32px;color:#e5e7eb;background:#171717;font:16px/1.6 system-ui,sans-serif'
})
