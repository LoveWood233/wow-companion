import { Client } from '@wow-companion/server-sdk'

/** Ignore other hook events and use one short-lived connection per user prompt. */
export async function forwardHook(input: string): Promise<void> {
  if (!input.trim()) {
    throw new Error('Expected a Claude Code hook on stdin.')
  }

  let event: unknown
  try {
    event = JSON.parse(input)
  }
  catch {
    // A native JSON error may quote the user's prompt.
    throw new Error('Expected valid JSON on stdin.')
  }

  if (typeof event !== 'object' || !event || !('hook_event_name' in event)
    || typeof event.hook_event_name !== 'string' || !event.hook_event_name.trim()) {
    throw new Error('Expected a hook_event_name string.')
  }
  if (event.hook_event_name !== 'UserPromptSubmit') {
    return
  }
  if (!('prompt' in event) || typeof event.prompt !== 'string' || !event.prompt.trim()) {
    throw new Error('UserPromptSubmit requires a non-empty prompt string.')
  }

  const client = new Client({
    name: 'proj-wow-companion:plugin-claude-code',
    autoConnect: false,
    autoReconnect: false,
  })
  try {
    await client.connect({ timeout: 5000 })
    client.sendOrThrow({ type: 'input:text', data: { text: event.prompt } })
  }
  finally {
    client.close()
  }
}
