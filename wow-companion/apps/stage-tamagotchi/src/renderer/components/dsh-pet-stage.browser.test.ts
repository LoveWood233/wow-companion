import type { DshPetGameActivity } from '../../shared/dsh-pet'

import { parse } from 'valibot'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from 'vitest-browser-vue'
import { cdp, page } from 'vitest/browser'
import { defineComponent, h, nextTick, ref } from 'vue'

import manifest from '../../shared/dsh-pet-actions.json'
import shortWebmUrl from './__fixtures__/three-frames.webm?url'
import DshPetStage from './dsh-pet-stage.vue'

import { dshPetPackSchema } from '../../shared/dsh-pet'
import { wowClassPetDefinitions } from '../../shared/wow-class-pets'
import { PetVideo } from '../utils/pet-video'

import 'virtual:uno.css'

const root = `dsh-pet://classes/warrior/${'a'.repeat(64)}`
const warriorIdleUrl = Object.values(import.meta.glob<string>('../../../../../../assets/video-webm/战士/待机呼吸休闲.webm', { eager: true, import: 'default', query: '?url' }))[0]
const shamanIdleUrl = Object.values(import.meta.glob<string>('../../../../../../assets/video-webm/萨满/待机呼吸休闲.webm', { eager: true, import: 'default', query: '?url' }))[0]
const relayMedia = import.meta.glob<string>('../../../../../../assets/video-webm/{战士,萨满,法师}/{侧身急躁跑,待机呼吸休闲}.webm', { eager: true, import: 'default', query: '?url' })
const opened: { clip: PetVideo, loop: boolean, media: Blob }[] = []
const requests: string[] = []
const nativeFetch = globalThis.fetch.bind(globalThis)
const openWebm = PetVideo.open.bind(PetVideo)

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, options) => {
    const url = input instanceof Request ? input.url : String(input)
    if (!url.startsWith('dsh-pet://classes/'))
      return nativeFetch(input, options)
    requests.push(decodeURIComponent(url).split('/').at(-1)!)
    return nativeFetch(shortWebmUrl, options)
  })
  vi.spyOn(PetVideo, 'open').mockImplementation(async (media, loop, signal) => {
    const clip = await openWebm(media, loop, signal)
    opened.push({ clip, loop, media })
    return clip
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  requests.length = 0
  opened.length = 0
})

function fixture(initial = parse(dshPetPackSchema, { ...manifest, id: 'wow-class-warrior', name: '战士', baseUrl: root }), randomWhenIdle = false, classRelay = false) {
  const pack = ref(initial)
  const paused = ref(false)
  const sleeping = ref(false)
  const gameActivity = ref<DshPetGameActivity>()
  const thinking = ref(false)
  const speaking = ref(false)
  const interactionActive = ref(false)
  const facing = ref<'left' | 'right'>('left')
  const scale = ref(1)
  const state = ref<'pending' | 'loading' | 'mounted'>('pending')
  const error = vi.fn()
  const reset = vi.fn()
  const pointerHeld = vi.fn()
  const dragMove = vi.fn()
  const stage = ref<InstanceType<typeof DshPetStage>>()
  const screen = render(defineComponent({
    setup: () => () => h('div', { style: { width: '640px', height: '360px' } }, [h(DshPetStage, {
      'ref': stage,
      'pack': pack.value,
      'classRelay': classRelay,
      'paused': paused.value,
      'sleeping': sleeping.value,
      'gameActivity': gameActivity.value,
      'thinking': thinking.value,
      'speaking': speaking.value,
      'interactionActive': interactionActive.value,
      'randomWhenIdle': randomWhenIdle,
      'facing': facing.value,
      'scale': scale.value,
      'state': state.value,
      'onUpdate:state': value => state.value = value,
      'onUpdate:sleeping': value => sleeping.value = value,
      'onUpdate:facing': value => facing.value = value,
      'onError': error,
      'onReset': reset,
      'onPointerHeld': pointerHeld,
      'onDragMove': dragMove,
    })]),
  }))
  return { pack, paused, sleeping, gameActivity, thinking, speaking, interactionActive, facing, scale, state, error, reset, stage, screen, pointerHeld, dragMove }
}

async function mountedStage(value: ReturnType<typeof fixture>) {
  await value.screen
  await vi.waitFor(() => {
    expect(value.error.mock.calls).toEqual([])
    expect(value.state.value).toBe('mounted')
  }, { timeout: 4_000 })
  expect(value.error).not.toHaveBeenCalled()
  return value.stage.value!.canvasElement()!
}

function requestedClips() {
  return () => requests
}

function playing() {
  return opened.at(-1)!
}

async function finishPlayingClip() {
  const was = playing()
  await vi.waitFor(() => expect(playing()).not.toBe(was), { timeout: 2000 })
}

function cdpPoint(element: Element, offsetX: number, offsetY: number) {
  const rect = element.getBoundingClientRect()
  const frame = window.frameElement?.getBoundingClientRect()
  const scale = frame ? frame.width / window.innerWidth : 1
  return { x: (rect.x + offsetX) * scale + (frame?.x ?? 0), y: (rect.y + offsetY) * scale + (frame?.y ?? 0), scale }
}

function petBodyPoint(canvas: HTMLCanvasElement) {
  const row = canvas.getContext('2d')!.getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data
  const alpha = row.findIndex((v, i) => i % 4 === 3 && v > 220)
  expect(alpha).toBeGreaterThan(0)
  const rect = canvas.getBoundingClientRect()
  return cdpPoint(canvas, (Math.floor(alpha / 4) + 4) * rect.width / canvas.width, rect.height / 2)
}

function sendMouse(type: 'mousePressed' | 'mouseReleased' | 'mouseMoved', point: { x: number, y: number }, button: 'left' | 'right' = 'left') {
  const { x, y } = point
  return cdp().send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button,
    buttons: type === 'mouseReleased' ? 0 : button === 'left' ? 1 : 2,
    clickCount: 1,
  })
}

function classPack(directory: 'mage' | 'warrior' | 'shaman') {
  const definition = wowClassPetDefinitions.find(entry => entry.directory === directory)!
  return parse(dshPetPackSchema, { ...manifest, id: `wow-class-${directory}`, name: definition.name, baseUrl: root.replace('/warrior/', `/${directory}/`) })
}

async function relayStage(intercept?: (path: string) => Promise<Response | undefined>) {
  const sources = new WeakMap<Blob, string>()
  const paths: string[] = []
  vi.mocked(globalThis.fetch).mockImplementation(async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input), document.baseURI)
    if (url.protocol !== 'dsh-pet:')
      return nativeFetch(input, options)
    const [, directory, , file] = decodeURIComponent(url.pathname).split('/')
    const name = wowClassPetDefinitions.find(entry => entry.directory === directory)!.name
    const path = `${name}/${file}`
    paths.push(path)
    const override = await intercept?.(path)
    if (override)
      return override
    const response = await nativeFetch(relayMedia[`../../../../../../assets/video-webm/${path}`] ?? shortWebmUrl, options)
    const read = response.blob.bind(response)
    vi.spyOn(response, 'blob').mockImplementation(async () => {
      const blob = await read()
      sources.set(blob, path)
      return blob
    })
    return response
  })
  const value = fixture(classPack('warrior'), false, true)
  const canvas = await mountedStage(value)
  const active = () => opened.filter(({ clip }) => clip.video.hasAttribute('src')).map(({ media }) => sources.get(media))
  value.reset.mockClear()
  return { value, canvas, paths, active }
}

function hasRunner(canvas: HTMLCanvasElement, fraction: number) {
  const x = Math.floor(canvas.width * fraction)
  const y = Math.floor(canvas.height / 2)
  const pixels = canvas.getContext('2d')!.getImageData(x, y, Math.ceil(canvas.width / 5), 1).data
  return pixels.some((v, i) => i % 4 === 3 && v > 200)
}

describe('class relay on the desktop', () => {
  it.each(['wow-class-warrior', 'custom-preview'])('skips the relay when a warrior switches to %s', async (id) => {
    const { value, active } = await relayStage()
    const original = playing().clip
    value.pack.value = { ...value.pack.value, id, baseUrl: root.replace('a'.repeat(64), 'b'.repeat(64)) }
    await vi.waitFor(() => expect(original.video.hasAttribute('src')).toBe(false))
    await mountedStage(value)
    expect(active()).toEqual(['战士/待机呼吸休闲.webm'])
    expect(opened).toHaveLength(2)
    expect(value.error).not.toHaveBeenCalled()
  })

  it('keeps the visible pet until both runners are ready, then pauses and resumes the handoff', async () => {
    const ready = Promise.withResolvers<void>()
    const { value, canvas, paths, active } = await relayStage(async (path) => {
      if (path === '萨满/侧身急躁跑.webm')
        await ready.promise
      return undefined
    })
    expect(active()).toEqual(['战士/待机呼吸休闲.webm'])
    value.pack.value = classPack('shaman')
    value.gameActivity.value = { identity: 'new-login', afk: false, campfire: false }
    await vi.waitFor(() => expect(paths).toContain('萨满/侧身急躁跑.webm'))
    expect(value.state.value).toBe('mounted')
    expect(hasRunner(canvas, 0.4)).toBe(true)
    ready.resolve()
    await vi.waitFor(() => {
      expect(hasRunner(canvas, 0)).toBe(true)
      expect(hasRunner(canvas, 0.8)).toBe(true)
    }, { timeout: 3_000, interval: 20 })
    value.paused.value = true
    await nextTick()
    expect(active()).toContain('战士/侧身急躁跑.webm')
    expect(active()).toContain('萨满/侧身急躁跑.webm')
    const frozen = canvas.toDataURL()
    await new Promise(resolve => setTimeout(resolve, 200))
    expect(canvas.toDataURL()).toBe(frozen)
    value.paused.value = false
    await vi.waitFor(() => expect(active()).toEqual(['萨满/待机呼吸休闲.webm']), { timeout: 3_000 })
    expect(hasRunner(canvas, 0.4)).toBe(true)
    expect(paths.filter(path => path === '战士/侧身急躁跑.webm')).toHaveLength(1)
    expect(value.reset).not.toHaveBeenCalled()
    expect(value.error).not.toHaveBeenCalled()
  }, 8_000)

  it('discards a delayed login when the next class arrives', async () => {
    const delayed = Promise.withResolvers<void>()
    const { value, paths, active } = await relayStage(async (path) => {
      if (path === '萨满/待机呼吸休闲.webm')
        await delayed.promise
      return undefined
    })
    value.pack.value = classPack('shaman')
    await vi.waitFor(() => expect(paths).toContain('萨满/待机呼吸休闲.webm'))
    value.pack.value = classPack('mage')
    await vi.waitFor(() => expect(paths).toContain('法师/待机呼吸休闲.webm'))
    delayed.resolve()
    await vi.waitFor(() => expect(active()).toEqual(['法师/待机呼吸休闲.webm']), { timeout: 4_000 })
    expect(value.state.value).toBe('mounted')
    expect(value.error).not.toHaveBeenCalled()
  }, 7_000)

  it('releases both running videos if a third class takes over mid-relay', async () => {
    const { value, canvas, active } = await relayStage()
    value.pack.value = classPack('shaman')
    await vi.waitFor(() => expect(active()).toContain('萨满/侧身急躁跑.webm'))
    value.pack.value = classPack('mage')
    await vi.waitFor(() => expect(active()).toEqual(['法师/待机呼吸休闲.webm']), { timeout: 4_000 })
    expect(hasRunner(canvas, 0.4)).toBe(true)
    expect(value.reset).not.toHaveBeenCalled()
    expect(value.error).not.toHaveBeenCalled()
  }, 6_000)

  it('defers the relay until the current drag ends', async () => {
    const { value, canvas, active } = await relayStage()
    const point = petBodyPoint(canvas)
    const moved = { x: point.x + 24 * point.scale, y: point.y }
    await sendMouse('mousePressed', point)
    try {
      await sendMouse('mouseMoved', moved)
      await vi.waitFor(() => expect(active()).toContain('战士/被鼠标拖拽悬空反馈.webm'))
      value.pack.value = classPack('shaman')
      await nextTick()
      expect(value.pointerHeld.mock.calls).toEqual([[true]])
      expect(active()).toContain('战士/被鼠标拖拽悬空反馈.webm')
    }
    finally {
      await sendMouse('mouseReleased', moved)
    }
    await vi.waitFor(() => expect(active()).toContain('萨满/侧身急躁跑.webm'), { timeout: 2_000 })
    expect(value.pointerHeld.mock.calls).toEqual([[true], [false]])
    expect(value.error).not.toHaveBeenCalled()
  })

  it('lets a new drag take priority over a relay already in motion', async () => {
    const { value, canvas, active } = await relayStage()
    value.pack.value = classPack('shaman')
    await vi.waitFor(() => expect(active()).toContain('萨满/侧身急躁跑.webm'))
    const point = petBodyPoint(canvas)
    const moved = { x: point.x + 24 * point.scale, y: point.y }
    await sendMouse('mousePressed', point)
    try {
      await sendMouse('mouseMoved', moved)
      await vi.waitFor(() => expect(active()).toEqual(['萨满/被鼠标拖拽悬空反馈.webm']))
      expect(value.dragMove).toHaveBeenCalledOnce()
    }
    finally {
      await sendMouse('mouseReleased', moved)
    }
    await vi.waitFor(() => expect(active()).toEqual(['萨满/待机呼吸休闲.webm']))
    expect(value.error).not.toHaveBeenCalled()
  })

  it('keeps the new idle available if its running video fails', async () => {
    const { value, canvas, active } = await relayStage(async path => path === '萨满/侧身急躁跑.webm' ? new Response(null, { status: 404 }) : undefined)
    value.pack.value = classPack('shaman')
    await vi.waitFor(() => expect(active()).toEqual(['萨满/待机呼吸休闲.webm']), { timeout: 2_000 })
    expect(hasRunner(canvas, 0.4)).toBe(true)
    expect(value.reset).not.toHaveBeenCalled()
    expect(value.error).not.toHaveBeenCalled()
  })
})

describe('class WebM playback', () => {
  it('lifts a stationary mouse at 500 ms and keeps that loop during subsequent movement', async () => {
    const value = fixture(undefined, true)
    value.paused.value = true
    const canvas = await mountedStage(value)
    const point = petBodyPoint(canvas)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await sendMouse('mousePressed', point)
      vi.advanceTimersByTime(499)
      expect(requests).not.toContain('被鼠标拖拽悬空反馈.webm')
      vi.advanceTimersByTime(1)
      expect(requests.at(-1)).toBe('被鼠标拖拽悬空反馈.webm')
      expect(value.dragMove).not.toHaveBeenCalled()
      await sendMouse('mouseMoved', { x: point.x + 20 * point.scale, y: point.y })
      expect(value.dragMove).toHaveBeenCalledOnce()
      expect(requests.filter(name => name === '被鼠标拖拽悬空反馈.webm')).toHaveLength(1)
    }
    finally {
      vi.useRealTimers()
      await sendMouse('mouseReleased', point)
    }
    expect(requests.at(-1)).not.toBe('被鼠标拖拽悬空反馈.webm')
    expect(requests.some(name => name.startsWith('点击回应-'))).toBe(false)
    expect(value.pointerHeld.mock.calls).toEqual([[true], [false]])
  })

  it.each(['release', 'cancel', 'blur', 'transparent', 'right'] as const)('does not trigger a long press after %s', async (scenario) => {
    const value = fixture()
    value.paused.value = true
    const canvas = await mountedStage(value)
    const point = scenario === 'transparent' ? cdpPoint(canvas, 4, 4) : petBodyPoint(canvas)
    const button = scenario === 'right' ? 'right' : 'left'
    let pointerId = 0
    canvas.addEventListener('pointerdown', event => pointerId = event.pointerId, { once: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await sendMouse('mousePressed', point, button)
      vi.advanceTimersByTime(499)
      if (scenario === 'release')
        await sendMouse('mouseReleased', point)
      else if (scenario === 'cancel')
        canvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId }))
      else if (scenario === 'blur')
        window.dispatchEvent(new FocusEvent('blur'))
      vi.advanceTimersByTime(501)
      expect(requests).not.toContain('被鼠标拖拽悬空反馈.webm')
      expect(requests.some(name => name.startsWith('点击回应-'))).toBe(scenario === 'release')
      expect(value.dragMove).not.toHaveBeenCalled()
    }
    finally {
      vi.useRealTimers()
      if (scenario !== 'release')
        await sendMouse('mouseReleased', point, button)
    }
  })

  it.each([false, true])('holds the drag loop until the mouse releases, starting with AFK=%s', async (afk) => {
    const value = fixture(undefined, true)
    value.gameActivity.value = { identity: 'player', afk }
    const canvas = await mountedStage(value)
    const { x, y, scale } = cdpPoint(canvas, 40, 40)
    const session = cdp()
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, x, y, clickCount: 1 })
    try {
      await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, x: x + 2 * scale, y })
      expect(value.dragMove).not.toHaveBeenCalled()
      await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, x: x + 30 * scale, y })
      await vi.waitFor(() => {
        expect(requests.at(-1)).toBe('被鼠标拖拽悬空反馈.webm')
        expect(playing().loop).toBe(true)
      })
      await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, x: x + 50 * scale, y })
      expect(value.dragMove).toHaveBeenCalledTimes(2)
      expect(value.dragMove.mock.calls[1]![1]).toEqual(value.dragMove.mock.calls[0]![1])
      expect(value.pointerHeld.mock.calls).toEqual([[true]])
      value.gameActivity.value = { identity: 'player', afk: !afk }
      value.thinking.value = true
      await nextTick()
      expect(requests.at(-1)).toBe('被鼠标拖拽悬空反馈.webm')
    }
    finally {
      await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, x: x + 50 * scale, y, clickCount: 1 })
    }
    await vi.waitFor(() => expect(requests.at(-1)).toMatch(afk ? /^工作状态-/ : /^睡觉-/))
    expect(value.pointerHeld.mock.calls).toEqual([[true], [false]])
    expect(requests.filter(name => name === '被鼠标拖拽悬空反馈.webm')).toHaveLength(1)
    expect(requests.some(name => name.startsWith('点击回应-'))).toBe(false)
  })

  it('starts the main stage in the random action groups and keeps choosing another random action after each clip', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const clips = requestedClips()
    const value = fixture(undefined, true)
    await mountedStage(value)
    const randomActions = manifest.animations.categories.flatMap(category => category.actions.map(action => `${action}.webm`))
    expect(randomActions).toContain(clips().at(-1))
    for (let index = 0; index < 3; index++) {
      const previous = clips().at(-1)
      await finishPlayingClip()
      expect(randomActions).toContain(clips().at(-1))
      expect(clips().at(-1)).not.toBe(previous)
    }
    expect(clips()).not.toContain('待机呼吸休闲.webm')
    expect(clips()).not.toContain('东张西望.webm')
    expect(value.error).not.toHaveBeenCalled()
  })

  it('returns the main stage to a random group after clicks and completed model work', async () => {
    const clips = requestedClips()
    const value = fixture(undefined, true)
    await mountedStage(value)
    const randomActions = manifest.animations.categories.flatMap(category => category.actions.map(action => `${action}.webm`))
    const initialSource = playing()
    // The click clip only lasts three frames. Freeze its clock until the browser has delivered the pointer events.
    value.paused.value = true
    await nextTick()
    await page.getByRole('button', { name: '战士' }).click()
    await vi.waitFor(() => {
      expect(manifest.animations.clicks.map(action => `${action}.webm`)).toContain(clips().at(-1))
      expect(playing()).not.toBe(initialSource)
    })
    value.paused.value = false
    await nextTick()
    await finishPlayingClip()
    expect(randomActions).toContain(clips().at(-1))
    const randomSource = playing()
    value.thinking.value = true
    await vi.waitFor(() => {
      expect(clips().at(-1)).toMatch(/^工作状态-/)
      expect(playing()).not.toBe(randomSource)
    })
    value.thinking.value = false
    await vi.waitFor(() => expect(randomActions).toContain(clips().at(-1)))
    expect(value.error).not.toHaveBeenCalled()
  })

  it('holds basic idle during active user input and resumes a random group when interaction ends', async () => {
    const clips = requestedClips()
    const value = fixture(undefined, true)
    await mountedStage(value)
    const randomActions = manifest.animations.categories.flatMap(category => category.actions.map(action => `${action}.webm`))
    expect(randomActions).toContain(clips().at(-1))
    const initialSource = playing()
    value.interactionActive.value = true
    await vi.waitFor(() => {
      expect(clips().at(-1)).toBe('待机呼吸休闲.webm')
      expect(playing()).not.toBe(initialSource)
    })
    value.interactionActive.value = false
    await vi.waitFor(() => expect(randomActions).toContain(clips().at(-1)))
    expect(value.error).not.toHaveBeenCalled()
  })

  it('returns to random groups only after the explicit AFK wake clip finishes', async () => {
    const clips = requestedClips()
    const value = fixture(undefined, true)
    await mountedStage(value)
    const initialSource = playing()
    value.gameActivity.value = { identity: 'first-login', afk: true, campfire: false }
    await vi.waitFor(() => {
      expect(clips().at(-1)).toBe('睡觉-开始.webm')
      expect(playing()).not.toBe(initialSource)
    })
    await finishPlayingClip()
    expect(clips().at(-1)).toBe('睡觉-循环.webm')
    expect(playing()?.loop).toBe(true)
    value.gameActivity.value = { identity: 'first-login', afk: false, campfire: false }
    await vi.waitFor(() => {
      expect(clips().at(-1)).toBe('睡觉-起来.webm')
      expect(playing()?.loop).toBe(false)
    })
    await finishPlayingClip()
    const randomActions = manifest.animations.categories.flatMap(category => category.actions.map(action => `${action}.webm`))
    expect(randomActions).toContain(clips().at(-1))
    expect(clips().filter(action => action === '睡觉-起来.webm')).toHaveLength(1)
    expect(value.error).not.toHaveBeenCalled()
  })

  it('restores random main-stage actions when a live campfire buff ends or becomes unavailable', async () => {
    const clips = requestedClips()
    const value = fixture(undefined, true)
    await mountedStage(value)
    const randomActions = manifest.animations.categories.flatMap(category => category.actions.map(action => `${action}.webm`))
    for (const campfire of [false, undefined]) {
      value.gameActivity.value = { identity: 'first-login', afk: false, campfire: true }
      await vi.waitFor(() => expect(manifest.animations.baifan.map(action => `${action}.webm`)).toContain(clips().at(-1)))
      value.gameActivity.value = { identity: 'first-login', afk: false, campfire }
      await vi.waitFor(() => expect(randomActions).toContain(clips().at(-1)))
    }
    expect(value.error).not.toHaveBeenCalled()
  })

  it('uses one AFK start, repeated sleep, and one explicit wake before returning to model work', async () => {
    const clips = requestedClips()
    const value = fixture()
    await mountedStage(value)
    const idleSource = playing()
    value.thinking.value = true
    await vi.waitFor(() => {
      expect(clips().at(-1)).toMatch(/^工作状态-/)
      expect(playing()).not.toBe(idleSource)
    })
    const workingSource = playing()
    value.gameActivity.value = { identity: 'first-login', afk: true, campfire: true }
    await vi.waitFor(() => {
      expect(clips().at(-1)).toBe('睡觉-开始.webm')
      expect(playing()).not.toBe(workingSource)
      expect(playing()?.loop).toBe(false)
    })
    await finishPlayingClip()
    await vi.waitFor(() => expect(playing()?.loop).toBe(true))
    expect(clips().at(-1)).toBe('睡觉-循环.webm')
    value.sleeping.value = true
    await nextTick()
    value.sleeping.value = false
    await nextTick()
    expect(clips().filter(name => name === '睡觉-开始.webm')).toHaveLength(1)
    expect(playing()?.loop).toBe(true)
    value.gameActivity.value = { identity: 'first-login', campfire: true }
    await nextTick()
    expect(clips().filter(name => name === '睡觉-起来.webm')).toHaveLength(0)
    value.gameActivity.value = { identity: 'first-login', afk: false, campfire: false }
    await vi.waitFor(() => {
      expect(clips().at(-1)).toBe('睡觉-起来.webm')
      expect(playing()?.loop).toBe(false)
    })
    value.gameActivity.value = { identity: 'first-login', afk: false, campfire: false }
    await nextTick()
    expect(clips().filter(name => name === '睡觉-起来.webm')).toHaveLength(1)
    await finishPlayingClip()
    expect(clips().at(-1)).toMatch(/^工作状态-/)
    expect(value.error).not.toHaveBeenCalled()
  })

  it('clears disconnected or replaced player activity without playing an awake clip for the old character', async () => {
    const clips = requestedClips()
    const value = fixture()
    await mountedStage(value)
    const idle = playing()
    value.gameActivity.value = { identity: 'first-login', afk: true }
    await vi.waitFor(() => expect(playing()).not.toBe(idle))
    value.gameActivity.value = undefined
    await vi.waitFor(() => expect(clips().at(-1)).toBe('待机呼吸休闲.webm'))
    expect(clips()).not.toContain('睡觉-起来.webm')
    value.gameActivity.value = { identity: 'other-login', afk: false, campfire: false }
    await nextTick()
    expect(clips()).not.toContain('睡觉-起来.webm')
    expect(value.error).not.toHaveBeenCalled()
  })

  it('runs all five campfire actions after model work and stops when the buff becomes unknown', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const clips = requestedClips()
    const value = fixture()
    await mountedStage(value)
    const idleSource = playing()
    value.thinking.value = true
    await vi.waitFor(() => {
      expect(clips().at(-1)).toMatch(/^工作状态-/)
      expect(playing()).not.toBe(idleSource)
    })
    const workingSource = playing()
    value.gameActivity.value = { identity: 'first-login', afk: false, campfire: true }
    await nextTick()
    expect(clips()).not.toContain('期待开饭.webm')
    value.thinking.value = false
    await vi.waitFor(() => expect(clips().at(-1)).toBe('开心小跑.webm'))
    await vi.waitFor(() => expect(playing()).not.toBe(workingSource))
    for (const expected of ['期待开饭.webm', '吃饭·碗饭.webm', '吃饭团.webm', '侧身急躁跑.webm']) {
      await finishPlayingClip()
      expect(clips().at(-1)).toBe(expected)
    }
    value.gameActivity.value = { identity: 'first-login', afk: false }
    await vi.waitFor(() => expect(clips().at(-1)).toBe('待机呼吸休闲.webm'))
    expect(value.error).not.toHaveBeenCalled()
  })

  it('decodes successive WebM frames with a transparent background', async () => {
    const value = fixture()
    const canvas = await mountedStage(value)
    const { clip } = playing()
    expect([clip.video.videoWidth, clip.video.videoHeight]).toEqual([24, 20])
    await vi.waitFor(() => expect(clip.video.currentTime).toBeGreaterThan(0))
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    let opaque = 0
    let transparent = 0
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index]! > 200)
        opaque++
      if (pixels[index] === 0)
        transparent++
    }
    expect(opaque).toBeGreaterThan(100)
    expect(transparent).toBeGreaterThan(100)
  })

  it.skipIf(!warriorIdleUrl)('plays the local warrior export with its original geometry and frame timings', async () => {
    const data = await (await nativeFetch(warriorIdleUrl!)).blob()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response(data))
    const value = fixture()
    await mountedStage(value)
    const { video } = playing().clip
    expect([video.videoWidth, video.videoHeight]).toEqual([504, 288])
    expect(video.duration).toBeCloseTo(241 / 24, 2)
    await vi.waitFor(() => expect(video.currentTime).toBeGreaterThan(1 / 24))
  })

  it('switches a mounted stage to the shipped shaman idle animation', async () => {
    const value = fixture()
    const canvas = await mountedStage(value)
    const previous = playing()
    expect(shamanIdleUrl).toBeTruthy()
    const data = await (await nativeFetch(shamanIdleUrl!)).blob()
    const baseUrl = root.replace('/warrior/', '/shaman/')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response(data))
    value.pack.value = parse(dshPetPackSchema, { ...manifest, id: 'wow-class-shaman', name: '萨满', baseUrl })
    await vi.waitFor(() => {
      expect(canvas.getAttribute('aria-label')).toBe('萨满')
      expect(playing()).not.toBe(previous)
      expect(playing().clip.video.currentTime).toBeGreaterThan(0)
    })
    expect(globalThis.fetch).toHaveBeenCalledWith(`${baseUrl}/${encodeURIComponent('待机呼吸休闲.webm')}`, expect.anything())
    expect([playing().clip.video.videoWidth, playing().clip.video.videoHeight]).toEqual([504, 288])
    expect(value.error).not.toHaveBeenCalled()
  })

  it('freezes and resumes the displayed frame without fetching another clip', async () => {
    const value = fixture()
    await mountedStage(value)
    value.paused.value = true
    await nextTick()
    const frozen = playing().clip.video.currentTime
    await new Promise(resolve => setTimeout(resolve, 250))
    expect(playing().clip.video.currentTime).toBe(frozen)
    value.paused.value = false
    await vi.waitFor(() => expect(playing().clip.video.currentTime).not.toBe(frozen))
    expect(requests).toHaveLength(1)
  })

  it('starts repeated interruptions from the visible image and fades back to transparency', async () => {
    const value = fixture()
    const canvas = await mountedStage(value)
    value.facing.value = 'right'
    value.paused.value = true
    await nextTick()
    const context = canvas.getContext('2d')!
    context.fillStyle = '#00ff00'
    context.fillRect(0, 0, 8, 8)
    const pixel = () => Array.from(context.getImageData(2, 2, 1, 1).data)
    for (const action of manifest.animations.clicks.slice(0, 2)) {
      await value.stage.value!.playAnimation(action)
      expect(pixel()).toEqual([0, 255, 0, 255])
    }
    let nextFrame: FrameRequestCallback | undefined
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      nextFrame = callback
      return 1
    })
    value.paused.value = false
    await nextTick()
    nextFrame!(10)
    nextFrame!(85)
    expect(pixel()[3]).toBeGreaterThan(100)
    expect(pixel()[3]).toBeLessThan(155)
    nextFrame!(180)
    expect(pixel()[3]).toBe(0)
    expect(value.error).not.toHaveBeenCalled()
  })

  it('keeps the current clip and its next action when an interrupt fails to load', async () => {
    const value = fixture()
    await mountedStage(value)
    const original = playing()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response(null, { status: 404 }))
    await value.stage.value!.playAnimation(manifest.animations.clicks[0]!)
    expect(value.error).toHaveBeenCalledTimes(1)
    expect(playing()).toBe(original)
    await finishPlayingClip()
  })

  it('waits for the new clip before changing facing after a turn', async () => {
    const value = fixture()
    await mountedStage(value)
    await value.stage.value!.playAnimation('东张西望', false, true)
    const facingAtRequest: string[] = []
    vi.mocked(globalThis.fetch).mockImplementationOnce((_input, options) => {
      facingAtRequest.push(value.facing.value)
      return nativeFetch(shortWebmUrl, options)
    })
    await finishPlayingClip()
    expect(facingAtRequest).toEqual(['left'])
    expect(value.facing.value).toBe('right')
  })

  it('replaces pending loads with the latest pack and retains a readable canvas', async () => {
    const value = fixture()
    value.pack.value = { ...value.pack.value, id: 'changed-first' }
    await nextTick()
    value.pack.value = { ...value.pack.value, id: 'changed-latest' }
    const canvas = await mountedStage(value)
    expect(canvas.getContext('2d')!.getImageData(0, 0, 1, 1).data.length).toBe(4)
    expect(opened.filter(({ clip }) => clip.video.hasAttribute('src'))).toHaveLength(1)
  })

  it('releases the outgoing frames after the active class changes', async () => {
    const value = fixture()
    value.paused.value = true
    await mountedStage(value)
    await page.getByRole('button', { name: '战士' }).click()
    await vi.waitFor(() => expect(opened).toHaveLength(2))
    expect(requests.at(-1)).toMatch(/^点击回应-/)
    const outgoing = playing().clip
    value.pack.value = { ...value.pack.value, id: 'wow-class-priest', baseUrl: root.replace('warrior', 'priest') }
    await nextTick()
    await mountedStage(value)
    expect(outgoing.video.hasAttribute('src')).toBe(false)
    expect(opened.filter(({ clip }) => clip.video.hasAttribute('src'))).toHaveLength(1)
  })

  it('accepts click animations and wakes a sleeping pet through its public model', async () => {
    const value = fixture()
    value.paused.value = true
    await mountedStage(value)
    await page.getByRole('button', { name: '战士' }).click()
    await vi.waitFor(() => expect(opened).toHaveLength(2))
    expect(requests.at(-1)).toMatch(/^点击回应-/)
    value.sleeping.value = true
    await nextTick()
    await page.getByRole('button', { name: '战士' }).click()
    await nextTick()
    expect(value.sleeping.value).toBe(false)
    expect(value.error).not.toHaveBeenCalled()
  })

  it('tapping or holding the stationary window handle does not lift or wake the pet', async () => {
    const value = fixture()
    value.sleeping.value = true
    await mountedStage(value)
    const handle = document.createElement('button')
    handle.textContent = 'Move pet window'
    handle.addEventListener('pointerdown', event => value.stage.value!.beginWindowDrag(event))
    document.body.prepend(handle)
    try {
      await page.getByRole('button', { name: 'Move pet window' }).click()
      expect(value.pointerHeld.mock.calls).toEqual([[true], [false]])
      const point = cdpPoint(handle, 4, 4)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        await sendMouse('mousePressed', point)
        vi.advanceTimersByTime(800)
        expect(requests).not.toContain('被鼠标拖拽悬空反馈.webm')
      }
      finally {
        vi.useRealTimers()
        await sendMouse('mouseReleased', point)
      }
      expect(value.pointerHeld.mock.calls).toEqual([[true], [false], [true], [false]])
      expect(value.dragMove).not.toHaveBeenCalled()
      expect(value.sleeping.value).toBe(true)
      expect(requests.some(name => name.startsWith('点击回应-'))).toBe(false)
    }
    finally {
      handle.remove()
    }
  })

  it('keeps the sleep start, repeating sleep and waking clips in the same sequence', async () => {
    const value = fixture()
    await mountedStage(value)
    value.sleeping.value = true
    await vi.waitFor(() => expect(requests.at(-1)).toBe('睡觉-开始.webm'))
    await vi.waitFor(() => expect(playing().loop).toBe(true), { timeout: 2000 })
    expect(requests.at(-1)).toBe('睡觉-循环.webm')
    await page.getByRole('button', { name: '战士' }).click()
    await vi.waitFor(() => expect(playing().loop).toBe(false))
    expect(requests.at(-1)).toBe('睡觉-起来.webm')
    await finishPlayingClip()
    expect(value.error).not.toHaveBeenCalled()
  })
})
