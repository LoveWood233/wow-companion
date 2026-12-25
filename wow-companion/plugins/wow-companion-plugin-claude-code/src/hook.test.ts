import { beforeEach, describe, expect, it, vi } from 'vitest'

import { forwardHook } from './hook'

const channel = vi.hoisted(() => ({
  connect: vi.fn<() => Promise<void>>(),
  sendOrThrow: vi.fn(),
  close: vi.fn(),
}))

vi.mock('@wow-companion/server-sdk', () => ({
  Client: class {
    connect = channel.connect
    sendOrThrow = channel.sendOrThrow
    close = channel.close
  },
}))

describe('forwardHook', () => {
  const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '  你好 👋  ' })

  beforeEach(() => {
    vi.resetAllMocks()
    channel.connect.mockResolvedValue(undefined)
  })

  it('forwards the prompt exactly once and closes the connection', async () => {
    await forwardHook(input)
    expect(channel.connect).toHaveBeenCalledWith({ timeout: 5000 })
    expect(channel.sendOrThrow).toHaveBeenCalledExactlyOnceWith({ type: 'input:text', data: { text: '  你好 👋  ' } })
    expect(channel.close).toHaveBeenCalledOnce()
  })

  it('ignores other events without connecting', async () => {
    await forwardHook('{"hook_event_name":"SessionStart"}')
    expect(channel.connect).not.toHaveBeenCalled()
    expect(channel.sendOrThrow).not.toHaveBeenCalled()
  })

  it.each(['', 'null', '{}', '{"hook_event_name":" "}', '{"hook_event_name":"UserPromptSubmit"}', '{"hook_event_name":"UserPromptSubmit","prompt":9}', '{"hook_event_name":"UserPromptSubmit","prompt":" "}'])(
    'rejects invalid input %j without connecting',
    async (value) => {
      await expect(forwardHook(value)).rejects.toThrow()
      expect(channel.connect).not.toHaveBeenCalled()
    },
  )

  it('does not echo malformed input in an error', async () => {
    await expect(forwardHook('private content')).rejects.toThrow(/^Expected valid JSON on stdin\.$/)
    expect(channel.connect).not.toHaveBeenCalled()
  })

  it('closes on failed connection and does not send', async () => {
    channel.connect.mockRejectedValue(new Error('offline'))
    await expect(forwardHook(input)).rejects.toThrow('offline')
    expect(channel.sendOrThrow).not.toHaveBeenCalled()
    expect(channel.close).toHaveBeenCalledOnce()
  })

  it('closes and reports a failed send', async () => {
    channel.sendOrThrow.mockImplementation(() => {
      throw new Error('disconnected')
    })
    await expect(forwardHook(input)).rejects.toThrow('disconnected')
    expect(channel.close).toHaveBeenCalledOnce()
  })
})
