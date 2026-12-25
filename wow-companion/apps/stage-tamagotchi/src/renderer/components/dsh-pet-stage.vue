<script setup lang="ts">
import type { DshPetGameActivity, DshPetPack } from '../../shared/dsh-pet'

import { onMounted, onScopeDispose, ref, watch } from 'vue'

import { petAnimationFile } from '../../shared/dsh-pet'
import { isPetCanvasTransparent } from '../utils/dsh-pet-alpha'
import { loadPetAnimation, nextPetAnimation, petStatusAnimation, pickPetAnimation, randomCategoryAnimation } from '../utils/dsh-pet-animation'
import { PetClassRelay, preloadClassRun } from '../utils/pet-class-relay'
import { PetVideo } from '../utils/pet-video'

const props = withDefaults(defineProps<{
  pack: DshPetPack
  classRelay?: boolean
  paused?: boolean
  sleeping?: boolean
  facing?: 'left' | 'right'
  animation?: string
  speaking?: boolean
  thinking?: boolean
  interactionActive?: boolean
  randomWhenIdle?: boolean
  emotion?: string
  gameActivity?: DshPetGameActivity
  scale?: number
}>(), { paused: false, sleeping: false, facing: 'left', animation: '', speaking: false, thinking: false, emotion: 'neutral', scale: 1 })
const emit = defineEmits<{
  'error': [error: Error]
  'reset': []
  'update:sleeping': [value: boolean]
  'update:facing': [value: 'left' | 'right']
  'pointerHeld': [held: boolean]
  'dragMove': [event: PointerEvent, grab: { x: number, y: number }]
  'contextmenu': [event: MouseEvent]
}>()
const state = defineModel<'pending' | 'loading' | 'mounted'>('state', { default: 'pending' })
const canvas = ref<HTMLCanvasElement>()
const direction = ref(props.facing)
let nextFacing: 'left' | 'right' | undefined
let clip: PetVideo | undefined
const lifetime = new AbortController()
let selectedRun: ReturnType<typeof preloadClassRun>
let displayedRun: ReturnType<typeof preloadClassRun>
let changePending = false
let relay: PetClassRelay | undefined
let generation = 0
let mounted = false
let controller: AbortController | undefined
let raf = 0
let previousFrame: number | undefined
let lastDrawTime = 0
let observer: ResizeObserver | undefined
let current = ''
let turnsAfterClip = false
let sleepPhase: 'awake' | 'start' | 'loop' | 'end' = 'awake'
let sleepSet: NonNullable<DshPetPack['animations']['sleep']>[number] | undefined
let activityIdentity = props.gameActivity?.identity
let gameAfk = props.gameActivity?.afk === true
let gameCampfire = props.gameActivity?.campfire === true
let campfireSequence: string[] = []
let campfireIndex = 0
let previousRun = ''
const longPressMs = 500
let pointer: {
  id: number
  screenX: number
  screenY: number
  grab: { x: number, y: number }
  dragging: boolean
  canActivate: boolean
  holdTimer?: number
} | undefined
const interruptFadeMs = 150
let interruptedFrame: { image: HTMLCanvasElement, elapsed: number } | undefined

function draw() {
  const surface = canvas.value
  const image = clip?.video
  const context = surface?.getContext('2d', { willReadFrequently: true })
  if (!surface || !context || !image || image.readyState < HTMLMediaElement.HAVE_CURRENT_DATA)
    return
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, surface.width, surface.height)
  const scale = Math.min(surface.width / image.videoWidth, surface.height / image.videoHeight) * Math.min(2, Math.max(0.5, props.scale))
  const width = image.videoWidth * scale
  const height = image.videoHeight * scale
  let incomingWeight = 1
  if (interruptedFrame) {
    if (interruptedFrame.elapsed < interruptFadeMs) {
      incomingWeight = interruptedFrame.elapsed / interruptFadeMs
      const image = interruptedFrame.image
      const fit = Math.min(surface.width / image.width, surface.height / image.height)
      const imageWidth = image.width * fit
      const imageHeight = image.height * fit
      context.save()
      context.globalAlpha = 1 - incomingWeight
      context.drawImage(image, (surface.width - imageWidth) / 2, (surface.height - imageHeight) / 2, imageWidth, imageHeight)
      context.restore()
    }
    else {
      interruptedFrame = undefined
    }
  }
  context.save()
  if (incomingWeight < 1) {
    // Add weighted premultiplied colors so transparent edges retain their opacity.
    context.globalCompositeOperation = 'lighter'
    context.globalAlpha = incomingWeight
  }
  if (relay) {
    const landing = relay.idleWeight
    context.globalAlpha *= 1 - landing
    relay.draw(context, width, height)
    if (landing === 0) {
      context.restore()
      return
    }
    context.globalCompositeOperation = 'lighter'
    context.globalAlpha = landing
  }
  if (direction.value === 'right') {
    context.translate(surface.width, 0)
    context.scale(-1, 1)
  }
  context.drawImage(image, (surface.width - width) / 2, (surface.height - height) / 2, width, height)
  context.restore()
}

function frame(time: number) {
  if (!mounted || props.paused)
    return
  const delta = previousFrame === undefined ? 0 : time - previousFrame
  previousFrame = time
  if (!clip)
    return
  try {
    if (clip.video.error)
      throw new Error(clip.video.error.message || 'Pet WebM playback failed')
    if (relay) {
      relay.elapsed += delta
      if (relay.finished) {
        relay.close()
        relay = undefined
        draw()
        startFrames()
        resumeActivity()
        return
      }
    }
    if (interruptedFrame)
      interruptedFrame.elapsed += delta
    if (time - lastDrawTime >= 30 || interruptedFrame || relay) {
      draw()
      lastDrawTime = time
    }
    if (clip.video.ended && !controller && !changePending) {
      advance()
      return
    }
    raf = requestAnimationFrame(frame)
  }
  catch (error) {
    emit('error', error instanceof Error ? error : new Error('Pet WebM playback failed'))
  }
}

function startFrames() {
  cancelAnimationFrame(raf)
  previousFrame = undefined
  const video = clip?.video
  if (!mounted || !video)
    return
  if (relay) {
    relay.setPaused(props.paused)
    if (!props.paused)
      raf = requestAnimationFrame(frame)
    return
  }
  if (props.paused) {
    video.pause()
    return
  }
  if (!video.ended) {
    void video.play().catch((error) => {
      if (mounted && clip?.video === video && !props.paused && error?.name !== 'AbortError')
        emit('error', error instanceof Error ? error : new Error('Pet WebM playback failed'))
    })
  }
  raf = requestAnimationFrame(frame)
}

function resize() {
  const element = canvas.value
  if (!element)
    return
  const bounds = element.getBoundingClientRect()
  const ratio = Math.min(devicePixelRatio || 1, 2, 2048 / Math.max(1, bounds.width), 2048 / Math.max(1, bounds.height))
  element.width = Math.max(1, Math.round(bounds.width * ratio))
  element.height = Math.max(1, Math.round(bounds.height * ratio))
  draw()
}

function playAnimation(name: string, loop = false, turn = false) {
  if (!relay && !changePending)
    return loadClip(name, loop, turn)
}

/** Keep the displayed frame while a replacement loads. Only the latest request can take ownership. */
async function loadClip(name: string, loop: boolean, turn: boolean, changingClass = false) {
  if (!mounted)
    return
  const ownGeneration = ++generation
  controller?.abort()
  const pending = new AbortController()
  controller = pending
  const signal = AbortSignal.any([pending.signal, AbortSignal.timeout(15_000)])
  if (!clip)
    state.value = 'loading'
  try {
    const pack = props.pack
    const target = selectedRun
    const media = await loadPetAnimation(pack, name, signal)
    const next = await PetVideo.open(media, loop, signal)
    const transition = changingClass && displayedRun && target && displayedRun.id !== target.id && !relay
      ? await PetClassRelay.open(displayedRun, target, signal)
      : undefined
    if (!mounted || generation !== ownGeneration || signal.aborted) {
      next.close()
      transition?.close()
      signal.throwIfAborted()
      return
    }
    interruptedFrame = undefined
    const surface = canvas.value
    if (clip && (changingClass || !clip.video.ended || nextFacing) && surface?.width && surface.height) {
      const image = document.createElement('canvas')
      image.width = surface.width
      image.height = surface.height
      const context = image.getContext('2d')
      if (context) {
        context.drawImage(surface, 0, 0)
        interruptedFrame = { image, elapsed: 0 }
      }
    }
    relay?.close()
    relay = transition
    displayedRun = target
    clip?.close()
    clip = next
    if (nextFacing) {
      direction.value = nextFacing
      nextFacing = undefined
      emit('update:facing', direction.value)
    }
    current = name
    turnsAfterClip = turn
    state.value = 'mounted'
    draw()
    startFrames()
    if (changingClass) {
      changePending = false
      if (!relay)
        resumeActivity()
    }
  }
  catch (error) {
    if (mounted && generation === ownGeneration && !pending.signal.aborted) {
      changePending = false
      emit('error', error instanceof Error ? error : new Error('Pet animation failed'))
    }
  }
  finally {
    if (controller === pending)
      controller = undefined
  }
}

function playCampfire() {
  const actions = props.pack.animations.baifan
  if (!actions?.length)
    return false
  if (campfireIndex >= campfireSequence.length) {
    const runs = actions.filter(name => name === '开心小跑' || name === '侧身急躁跑')
    previousRun = pickPetAnimation(runs, previousRun) ?? ''
    const meals = actions.filter(name => name !== '开心小跑' && name !== '侧身急躁跑')
    campfireSequence = previousRun ? [previousRun, ...meals] : meals
    campfireIndex = 0
  }
  const name = campfireSequence[campfireIndex++]
  if (!name)
    return false
  void playAnimation(name)
  return true
}

function playAmbientAnimation(advancePreview = false) {
  if (changePending || relay)
    return
  if (props.sleeping || gameAfk) {
    // Packs without a sleep sequence can still rest while the character is away.
    void playAnimation(pickPetAnimation(props.pack.animations.idle, current)!, true)
    return
  }
  if (props.speaking || props.thinking) {
    void playAnimation(petStatusAnimation(props.pack, props.speaking ? 'speaking' : 'thinking', current))
    return
  }
  if (gameCampfire && playCampfire())
    return
  if (props.randomWhenIdle && !props.interactionActive) {
    void playAnimation(randomCategoryAnimation(props.pack, current, nextFacing ?? direction.value))
    return
  }
  if (advancePreview && !props.randomWhenIdle) {
    const next = nextPetAnimation(props.pack, current, nextFacing ?? direction.value)
    void playAnimation(next.name, false, next.turn)
    return
  }
  void playAnimation(pickPetAnimation(props.pack.animations.idle, current)!, props.interactionActive)
}

function advance() {
  if (props.paused || pointer?.dragging)
    return
  if (sleepPhase === 'start' || sleepPhase === 'loop') {
    sleepPhase = 'loop'
    void playAnimation(pickPetAnimation(sleepSet!.loop, current)!, true)
    return
  }
  if (sleepPhase === 'end') {
    sleepPhase = 'awake'
    sleepSet = undefined
  }
  if (turnsAfterClip)
    nextFacing = direction.value === 'left' ? 'right' : 'left'
  playAmbientAnimation(true)
}

function setSleeping(value: boolean) {
  if (pointer?.dragging || relay || changePending)
    return
  if (value) {
    if (sleepPhase === 'start' || sleepPhase === 'loop')
      return
    const sets = props.pack.animations.sleep
    if (!sets?.length) {
      playAmbientAnimation()
      return
    }
    sleepSet = sets[Math.floor(Math.random() * sets.length)]
    sleepPhase = 'start'
    void playAnimation(pickPetAnimation(sleepSet!.start)!)
  }
  else if (sleepSet && sleepPhase !== 'end') {
    sleepPhase = 'end'
    void playAnimation(pickPetAnimation(sleepSet.end)!)
  }
  else if (!props.pack.animations.sleep?.length) {
    playAmbientAnimation()
  }
}

function resetActions() {
  current = ''
  nextFacing = undefined
  turnsAfterClip = false
  sleepPhase = 'awake'
  sleepSet = undefined
  campfireSequence = []
  campfireIndex = 0
  previousRun = ''
}

function resumeActivity() {
  if (props.sleeping || gameAfk)
    setSleeping(true)
  else if (props.speaking || props.thinking || gameCampfire)
    playAmbientAnimation()
}

function startClassChange() {
  resetActions()
  void loadClip(props.pack.animations.idle[0]!, false, false, true)
}

function selectPack() {
  selectedRun = props.classRelay ? preloadClassRun(props.pack, lifetime.signal) : undefined
  if (!clip || !selectedRun || !displayedRun) {
    retry()
    return
  }
  changePending = true
  if (!pointer?.dragging)
    startClassChange()
}

function retry() {
  emit('reset')
  generation++
  controller?.abort()
  cancelAnimationFrame(raf)
  relay?.close()
  relay = undefined
  changePending = false
  clip?.close()
  clip = undefined
  interruptedFrame = undefined
  const surface = canvas.value
  surface?.getContext('2d')?.clearRect(0, 0, surface.width, surface.height)
  resetActions()
  releasePointer()
  if ((props.sleeping || gameAfk) && props.pack.animations.sleep?.length)
    setSleeping(true)
  else
    playAmbientAnimation()
}

function pointerDown(event: PointerEvent, canActivate = true) {
  if (pointer || event.button !== 0 || !event.isPrimary)
    return
  canvas.value?.setPointerCapture(event.pointerId)
  pointer = {
    id: event.pointerId,
    screenX: event.screenX,
    screenY: event.screenY,
    grab: { x: event.screenX - window.screenX, y: event.screenY - window.screenY },
    dragging: false,
    canActivate,
  }
  if (canActivate && event.pointerType === 'mouse' && !isPetCanvasTransparent(canvas.value, event.clientX, event.clientY))
    pointer.holdTimer = window.setTimeout(startDragging, longPressMs)
  emit('pointerHeld', true)
}

function beginWindowDrag(event: PointerEvent) {
  pointerDown(event, false)
}

function startDragging() {
  if (!pointer || pointer.dragging)
    return
  window.clearTimeout(pointer.holdTimer)
  pointer.dragging = true
  const name = pickPetAnimation(props.pack.animations.drag)
  if (name) {
    if (relay) {
      cancelAnimationFrame(raf)
      relay.close()
      relay = undefined
    }
    changePending = false
    void loadClip(name, true, false)
  }
}

function pointerMove(event: PointerEvent) {
  if (!pointer || pointer.id !== event.pointerId)
    return
  if (!pointer.dragging) {
    if (Math.hypot(event.screenX - pointer.screenX, event.screenY - pointer.screenY) <= 6)
      return
    startDragging()
  }
  emit('dragMove', event, pointer.grab)
}

function releasePointer() {
  if (!pointer)
    return
  const { id, holdTimer } = pointer
  window.clearTimeout(holdTimer)
  pointer = undefined
  if (canvas.value?.hasPointerCapture(id))
    canvas.value.releasePointerCapture(id)
  emit('pointerHeld', false)
}

function finishGesture(event: PointerEvent | FocusEvent) {
  if (!pointer || (event instanceof PointerEvent && pointer.id !== event.pointerId))
    return
  const { dragging, canActivate } = pointer
  releasePointer()
  if (dragging && changePending) {
    startClassChange()
    return
  }
  if (!dragging) {
    if (canActivate && event.type === 'pointerup')
      activate()
    return
  }
  if (props.sleeping || gameAfk) {
    if (sleepSet && sleepPhase !== 'end') {
      sleepPhase = 'loop'
      void playAnimation(pickPetAnimation(sleepSet.loop)!, true)
    }
    else {
      setSleeping(true)
    }
  }
  else if (sleepSet) {
    sleepPhase = 'end'
    void playAnimation(pickPetAnimation(sleepSet.end)!)
  }
  else {
    playAmbientAnimation()
  }
}

function activate() {
  if (gameAfk || pointer?.dragging)
    return
  if (props.sleeping) {
    emit('update:sleeping', false)
    return
  }
  const name = pickPetAnimation(props.pack.animations.clicks, current)
  if (name)
    void playAnimation(name)
}

watch(() => props.pack, selectPack)
watch(() => props.facing, (value) => {
  nextFacing = undefined
  direction.value = value
  draw()
})
watch(() => props.scale, draw)
watch(() => props.animation, (value) => {
  if (value && !gameAfk && !pointer?.dragging)
    void playAnimation(value)
})
watch(() => props.sleeping, value => setSleeping(value || gameAfk))
watch(() => props.gameActivity, (activity) => {
  const previousAfk = gameAfk
  const previousCampfire = gameCampfire
  const changedPlayer = activityIdentity !== activity?.identity
  activityIdentity = activity?.identity
  if (changedPlayer) {
    gameAfk = activity?.afk === true
    campfireSequence = []
    campfireIndex = 0
    previousRun = ''
    if (!props.sleeping) {
      sleepPhase = 'awake'
      sleepSet = undefined
    }
  }
  else if (typeof activity?.afk === 'boolean') {
    gameAfk = activity.afk
  }
  gameCampfire = activity?.campfire === true
  if (!mounted)
    return
  if (props.sleeping || gameAfk) {
    if (sleepPhase === 'awake' || sleepPhase === 'end')
      setSleeping(true)
    return
  }
  if (!changedPlayer && previousAfk && activity?.afk === false) {
    setSleeping(false)
    return
  }
  // The new login can arrive before its pack. Let the current action run until the handoff.
  const restartActivity = previousCampfire !== gameCampfire || (changedPlayer && (previousAfk || gameCampfire))
  if (restartActivity && sleepPhase === 'awake' && !pointer?.dragging) {
    campfireSequence = []
    campfireIndex = 0
    playAmbientAnimation()
  }
})
watch(() => props.emotion, (emotion) => {
  if (sleepPhase !== 'awake' || props.speaking || props.thinking || gameCampfire || pointer?.dragging)
    return
  const animations: Record<string, string> = {
    happy: '工作状态-雀跃庆祝',
    sad: '工作状态-垂头叹气冒汗',
    angry: '点击回应-傲娇生气',
    surprised: '点击回应-害羞惊讶',
    think: '工作状态-思考冒泡',
    curious: '东张西望',
    question: '工作状态-原地踱步张望',
    awkward: '点击回应-害羞惊讶',
  }
  const name = animations[emotion]
  if (name && petAnimationFile(props.pack, name))
    void playAnimation(name)
})
watch([() => props.speaking, () => props.thinking, () => props.interactionActive], () => {
  if (sleepPhase !== 'awake' || pointer?.dragging)
    return
  playAmbientAnimation()
})
watch(() => props.paused, startFrames)

onMounted(() => {
  mounted = true
  observer = new ResizeObserver(resize)
  observer.observe(canvas.value!)
  window.addEventListener('pointerup', finishGesture)
  window.addEventListener('blur', finishGesture)
  resize()
  selectPack()
})
onScopeDispose(() => {
  mounted = false
  generation++
  controller?.abort()
  lifetime.abort()
  relay?.close()
  cancelAnimationFrame(raf)
  observer?.disconnect()
  window.removeEventListener('pointerup', finishGesture)
  window.removeEventListener('blur', finishGesture)
  releasePointer()
  clip?.close()
  clip = undefined
  interruptedFrame = undefined
})

defineExpose({ canvasElement: () => canvas.value, playAnimation, retry, beginWindowDrag })
</script>

<template>
  <div :class="['relative h-full w-full overflow-hidden']">
    <canvas
      ref="canvas"
      :aria-label="pack.name"
      role="button"
      tabindex="0"
      :class="['h-full w-full touch-none select-none']"
      @pointerdown="pointerDown"
      @pointermove="pointerMove"
      @pointercancel="finishGesture"
      @lostpointercapture="finishGesture"
      @dragstart.prevent
      @contextmenu="emit('contextmenu', $event)"
      @keydown.enter.exact="activate"
      @keydown.space.exact.prevent="activate"
    />
  </div>
</template>
