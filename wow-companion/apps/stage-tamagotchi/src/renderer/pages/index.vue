<script setup lang="ts">
import type { FullscreenGlideCurve, FullscreenMode } from '../../shared/eventa'

import { errorMessageFrom } from '@moeru/std'
import { refDebounced } from '@vueuse/core'
import { electron } from '@wow-companion/electron-eventa'
import {
  useElectronEventaInvoke,
  useElectronMouseAroundWindowBorder,
  useElectronMouseInElement,
  useElectronMouseInWindow,
  useElectronRelativeMouse,
} from '@wow-companion/electron-vueuse'
import { HearingStatus, HoloCoupon } from '@wow-companion/stage-ui/components'
import { useVoiceListening } from '@wow-companion/stage-ui/composables/voice-input-mode'
import { FULLSCREEN_WORKSPACE_FLAG } from '@wow-companion/stage-ui/libs/feature-flags'
import { useFeatureFlagsStore } from '@wow-companion/stage-ui/stores/feature-flags'
import { useOnboardingStore } from '@wow-companion/stage-ui/stores/onboarding'
import { useSettings } from '@wow-companion/stage-ui/stores/settings'
import { useVoiceStore } from '@wow-companion/stage-ui/stores/voice'
import { useVoiceMessagesStore } from '@wow-companion/stage-ui/stores/voice-messages'
import { storeToRefs } from 'pinia'
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuRoot, ContextMenuTrigger } from 'reka-ui'
import { computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import DshPetStage from '../components/dsh-pet-stage.vue'
import FullscreenBackdrop from '../components/fullscreen/fullscreen-backdrop.vue'
import FullscreenOverlay from '../components/fullscreen/fullscreen-overlay.vue'
import ControlsIslandRoot from '../components/stage-islands/controls-island/controls-island-root.vue'
import ControlsIsland from '../components/stage-islands/controls-island/index.vue'
import ResourceStatusIsland from '../components/stage-islands/resource-status-island/index.vue'
import SpeechCaptionBubble from '../components/stage-islands/speech-caption-bubble.vue'
import WowAdventureBubble from '../components/wow-adventure-bubble.vue'

import { defaultFullscreenSurface, electronAppIsWayland, electronFullscreenExit, electronFullscreenSetMode, electronMainWindowEnterFullscreen, electronMainWindowGetFullscreenState, electronMainWindowSetFullscreenBounds, electronOpenChat, electronOpenInlay, electronOpenOnboarding, electronOpenSettings } from '../../shared/eventa'
import { wowBlueAction } from '../../shared/eventa/wow-blue-posts'
import { fullscreenHostPages, fullscreenSurfaceOf } from '../components/fullscreen/surfaces'
import { useDshPetSpeech } from '../composables/use-dsh-pet-speech'
import { useFullscreenHost } from '../composables/use-fullscreen-host'
import { provideFullscreenLayout } from '../composables/use-fullscreen-layout'
import { usePushToTalkShortcut } from '../composables/use-push-to-talk-shortcut'
import { stageOpaqueAttribute } from '../composables/use-stage-painted-mask'
import { useWowClassPet } from '../composables/use-wow-class-pet'
import { useWowGuideStartup } from '../composables/use-wow-guide-startup'
import { useWowPetActivity } from '../composables/use-wow-pet-activity'
import { useControlsIslandStore } from '../stores/controls-island'
import { useDshPetStore } from '../stores/dsh-pet'
import { useFullscreenStore } from '../stores/fullscreen'
import { useStageWindowLifecycleStore } from '../stores/stage-window-lifecycle'
import { useToolSelectionStore } from '../stores/tools'
import { useWowCompanionStore } from '../stores/wow-companion'
import { isPetCanvasTransparent } from '../utils/dsh-pet-alpha'
import { resolveFadeOnHoverInteraction } from '../utils/fade-on-hover'

const hearingStatusElement = ref<HTMLElement>()
const authStatusElement = ref<HTMLElement>()
const { isOutside: outsideHearingStatus } = useElectronMouseInElement(hearingStatusElement)
const { isOutside: outsideAuthStatus } = useElectronMouseInElement(authStatusElement)
const controlsIslandRef = ref<InstanceType<typeof ControlsIsland>>()
const controlsIslandInteractionActive = shallowRef(false)
const widgetStageRef = ref<InstanceType<typeof DshPetStage>>()
const speechCaption = ref('')
const wowCompanion = useWowCompanionStore()
const { equipmentPrompt, chatterCaption } = storeToRefs(wowCompanion)
const currentPetPlayer = computed(() => {
  const player = wowCompanion.currentPlayer
  return player ? wowCompanion.profiles[player.game].state : undefined
})
useWowClassPet(currentPetPlayer)
const petGameActivity = useWowPetActivity(currentPetPlayer)
// Prompt text owns this surface until it closes. Discard its ordinary speech captions to prevent a stale return.
watch(equipmentPrompt, () => speechCaption.value = '', { flush: 'sync' })
function handleSpeechCaption(text: string) {
  if (text)
    wowCompanion.clearChatterCaption()
  speechCaption.value = equipmentPrompt.value ? '' : text
}
const stageCanvas = toRef(() => widgetStageRef.value?.canvasElement())
const componentStateStage = ref<'pending' | 'loading' | 'mounted'>('pending')
const stageMounted = computed(() => componentStateStage.value === 'mounted')
// A stage that fails to render never reaches `mounted`, so the loading overlay would
// keep covering the error surface. The error event ends the wait instead.
const stageError = shallowRef<Error>()

const isIgnoringMouseEvents = ref(false)
const shouldFadeOnCursorWithin = ref(false)

const onboardingStore = useOnboardingStore()
const openOnboarding = useElectronEventaInvoke(electronOpenOnboarding)
const openSettings = useElectronEventaInvoke(electronOpenSettings)
const blueAction = useElectronEventaInvoke(wowBlueAction)
useWowGuideStartup()

const { isOutside: isOutsideWindow } = useElectronMouseInWindow()
// The island already pairs its cursor signal with a DOM one and owns that decision, so
// read its answer rather than mounting a second set of listeners over the same element.
const isOutside = computed(() => controlsIslandRef.value?.isOutside ?? true)
const isOutsideFor250Ms = refDebounced(isOutside, 250)
const { x: relativeMouseX, y: relativeMouseY } = useElectronRelativeMouse()
const isTransparentByPixels = computed(() => isPetCanvasTransparent(stageCanvas.value, relativeMouseX.value, relativeMouseY.value, 25))
const isTransparentByPixelsExact = computed(() => isPetCanvasTransparent(stageCanvas.value, relativeMouseX.value, relativeMouseY.value))

const settingsStore = useSettings()
const { alwaysOnTop } = storeToRefs(settingsStore)
const pet = useDshPetStore()
const isLoading = computed(() => !stageMounted.value && !stageError.value && !pet.failed && (!pet.initialized || !!pet.pack))
const petSpeech = useDshPetSpeech()
watch(petSpeech.caption, handleSpeechCaption)
const petMenuOpen = ref(false)
const petSleeping = ref(false)
const petFacing = ref<'left' | 'right'>('left')
const petAnimation = ref<string>()
const openPetChat = useElectronEventaInvoke(electronOpenChat)
const grabbedWindowSize = shallowRef<{ width: number, height: number }>()
const setWindowBounds = useElectronEventaInvoke(electron.window.setBounds)
onMounted(() => void pet.initialize())
watch(() => pet.pack?.id, (id, previous) => {
  stageError.value = undefined
  if (!id || !previous)
    componentStateStage.value = 'pending'
  petSleeping.value = false
  petAnimation.value = undefined
})
function playRandomPetAction() {
  petSleeping.value = false
  if (!pet.pack)
    return
  const actions = pet.pack.animations.categories
    .filter(category => !category.noMirror || petFacing.value === 'left')
    .flatMap(category => category.actions)
    .filter(action => action !== petAnimation.value)
  petAnimation.value = actions[Math.floor(Math.random() * actions.length)] ?? pet.pack.animations.idle[0]
}
function handleStageRenderError(error: Error) {
  stageError.value = error
}
// The stage reports every reset, including a retry that changes no setting, so the
// overlay returns during the new load instead of hiding behind a stale error.
function handleStageReset() {
  stageError.value = undefined
}
const { stagePaused } = storeToRefs(useStageWindowLifecycleStore())
const { fadeOnHoverEnabled } = storeToRefs(useControlsIslandStore())
/**
 * Drives the Auto Hide fade. `true` means "do not fade", so any case without a usable
 * region sampler reports `true` and the stage stays visible.
 */
const isTransparent = computed(() => {
  if (stagePaused.value || componentStateStage.value !== 'mounted' || !fadeOnHoverEnabled.value)
    return true

  return isTransparentByPixels.value
})
/**
 * Whether the cursor sits on the stage canvas rather than on interface drawn over it.
 *
 * The pixel test can only answer for the canvas, and the canvas draws nothing beneath a
 * DOM overlay, so a button, a toast or a portaled panel floating over blank canvas
 * would read as empty space and lose its clicks. Ask the document what is really under
 * the cursor instead. This is a hit test, not an event, so it still answers while the
 * window is click-through.
 */
const isPointerOverStageCanvas = ref(false)
watch(
  [relativeMouseX, relativeMouseY, stageCanvas],
  () => {
    isPointerOverStageCanvas.value = document.elementFromPoint(relativeMouseX.value, relativeMouseY.value) === stageCanvas.value
  },
  // Read the updated canvas before deciding whether the stage receives pointer input.
  { immediate: true, flush: 'post' },
)
/**
 * Drives native click-through, and runs whether or not Auto Hide is on.
 *
 * `true` surrenders the pixel to the app below, the opposite sense of
 * {@link isTransparent}. The samplers report a missing canvas as transparent, so the
 * guards below are what keep the window interactive when nothing can answer. Godot
 * lands there: it draws a DOM panel and exposes no canvas to read.
 */
const isTransparentForMouseEvents = computed(() => {
  if (stagePaused.value || componentStateStage.value !== 'mounted')
    return false

  // Load-bearing, not a convenience. A scene swap unmounts the canvas while the state
  // still reads mounted, and both samplers answer "transparent" without one, which would
  // hand the whole window away, character included, until the next scene reports itself.
  if (!stageCanvas.value)
    return false

  if (!isPointerOverStageCanvas.value)
    return false

  return isTransparentByPixelsExact.value
})

const { isNearAnyBorder: isAroundWindowBorder } = useElectronMouseAroundWindowBorder({ threshold: 10 })
const isAroundWindowBorderFor250Ms = refDebounced(isAroundWindowBorder, 250)

// The controls Island hides while the cursor is away from the window. The edge
// band counts as the window, because a resize holds the cursor there. On
// Wayland the cursor signal can stick outside (#2521), so the Island stays.
const isWayland = ref(true)
// A failed probe keeps `true`, so the Island stays shown as before this feature.
useElectronEventaInvoke(electronAppIsWayland)()
  .then(value => isWayland.value = value)
  .catch(error => console.warn('[Main Page] Failed to detect Wayland; the controls Island stays shown:', errorMessageFrom(error)))
const cursorAwayFromWindow = computed(() => !isWayland.value && isOutsideWindow.value && !isAroundWindowBorder.value)

const setIgnoreMouseEvents = useElectronEventaInvoke(electron.window.setIgnoreMouseEvents)

const controlsOverlayActive = computed(() => petMenuOpen.value || controlsIslandRef.value?.overlayActive || false)

const fullscreen = useFullscreenStore()
const { phase: fullscreenPhase, active: fullscreenActive } = storeToRefs(fullscreen)
function holdPetPointer(held: boolean) {
  grabbedWindowSize.value = held ? { width: window.outerWidth, height: window.outerHeight } : undefined
}

function movePetWindow(event: PointerEvent, grab: { x: number, y: number }) {
  if (fullscreenActive.value || !grabbedWindowSize.value)
    return
  const x = Math.round(event.screenX - grab.x)
  const y = Math.round(event.screenY - grab.y)
  void setWindowBounds([{ x, y, ...grabbedWindowSize.value }]).catch(error => console.warn('[Pet drag] Failed to move window:', errorMessageFrom(error)))
}

const router = useRouter()
useFullscreenHost()
const enterFullscreenWindow = useElectronEventaInvoke(electronMainWindowEnterFullscreen)
const setFullscreenWindowBounds = useElectronEventaInvoke(electronMainWindowSetFullscreenBounds)
const exitFullscreenWindow = useElectronEventaInvoke(electronFullscreenExit)
const getFullscreenWindowState = useElectronEventaInvoke(electronMainWindowGetFullscreenState)
const setFullscreenMode = useElectronEventaInvoke(electronFullscreenSetMode)
const featureFlags = useFeatureFlagsStore()

/** The mode that the user chose: the experiment turns it on, and its variant names the window. */
const fullscreenMode = computed<FullscreenMode>(() => {
  if (!featureFlags.isEnabled(FULLSCREEN_WORKSPACE_FLAG.key))
    return 'off'
  return featureFlags.variantOf(FULLSCREEN_WORKSPACE_FLAG.key) === 'multi-window' ? 'multi-window' : 'single-window'
})

// The choice lives in page storage, so the page reports it. The main process moves what the mode shows to the window
// that the new mode names.
watch(fullscreenMode, async (mode) => {
  try {
    await setFullscreenMode({ mode })
  }
  catch (error) {
    console.error('[Main window fullscreen] Failed to report the mode:', errorMessageFrom(error))
  }
}, { immediate: true })

/**
 * The stage in fullscreen mode. It keeps one size in window pixels, so the canvas resizes only when the mode starts
 * and ends. A transform anchored at the top left scales it down to the size it had in the small window.
 */
interface StageLayout { width: number, height: number, offsetX: number, scale: number }
const stageLayout = shallowRef<StageLayout>()
/**
 * The area of the fullscreen mode, from the top left of the window. It clips the backdrop, the island, and the surface,
 * which keep their final layout, so they show as the area grows.
 */
const fullscreenArea = shallowRef<{ width: number, height: number }>()
/** The direction that the stage and the area move in now. `false` sets them at once. */
const fullscreenMotion = shallowRef<'open' | 'close' | false>(false)
type StageLayoutBounds = Awaited<ReturnType<typeof enterFullscreenWindow>>['bounds']

/** A part of the fullscreen transition. The window glide and the CSS transitions use the same curve. */
interface FullscreenMotion { duration: number, curve: FullscreenGlideCurve }
/**
 * The parts of the fullscreen transition. `height` also moves the window and scales the stage, so the bottom edge of
 * the stage and the area stays in place. `width` is slower, so the area fills the height first. Closing runs every part
 * along `close`, an ease-out curve that overshoots a little, so the character lands with a slight spring.
 */
const FULLSCREEN_MOTION = {
  height: { duration: 350, curve: [0.25, 1, 0.5, 1] },
  width: { duration: 500, curve: [0.33, 1, 0.68, 1] },
  close: { duration: 400, curve: [0.34, 1.1, 0.64, 1] },
} satisfies Record<string, FullscreenMotion>
/** The surface width, its drag, and the place of the stage beside the surface. The overlay reads the same layout. */
const fullscreenLayout = provideFullscreenLayout()

// The canvas keeps its size while the surface width changes, and the open stage follows by moving at once. A change
// during a transition waits, because it would cut the transition that the mode waits for.
watch(fullscreenLayout.stageOffset, (offsetX) => {
  if (fullscreenPhase.value === 'open' && !fullscreenMotion.value && stageLayout.value)
    stageLayout.value = { ...stageLayout.value, offsetX }
})

/** The bounds of the main window outside fullscreen mode, the work area, and the stage size in it. */
function planFor(home: StageLayoutBounds, workArea: StageLayoutBounds) {
  return { home, workArea, stage: fullscreenLayout.stageSizeIn(workArea) }
}

/** The CSS transitions of `parts` in the current direction, and none while nothing moves. */
function motionTransitions(...parts: [property: string, part: FullscreenMotion][]) {
  const direction = fullscreenMotion.value
  if (!direction)
    return []
  return parts.map(([property, part]) => {
    const { duration, curve } = direction === 'open' ? part : FULLSCREEN_MOTION.close
    return `${property} ${duration}ms cubic-bezier(${curve.join(', ')})`
  })
}

const stageFrameStyle = computed(() => {
  const layout = stageLayout.value
  if (!layout)
    return undefined
  return {
    position: 'fixed' as const,
    left: '0px',
    top: '0px',
    width: `${layout.width}px`,
    height: `${layout.height}px`,
    transformOrigin: '0 0',
    transform: `translateX(${layout.offsetX}px) scale(${layout.scale})`,
    transition: motionTransitions(['transform', FULLSCREEN_MOTION.height]).join(', ') || 'none',
  }
})

const fullscreenAreaStyle = computed(() => {
  const area = fullscreenArea.value
  if (!area)
    return undefined
  return {
    width: `${area.width}px`,
    height: `${area.height}px`,
    transition: motionTransitions(['width', FULLSCREEN_MOTION.width], ['height', FULLSCREEN_MOTION.height]).join(', ') || 'none',
  }
})

/** The stage at its fullscreen size, drawn as large as it was in the small window, with the character centered as before. */
function homeStageLayout(plan: ReturnType<typeof planFor>): StageLayout {
  const scale = plan.home.height / plan.stage.height
  return { ...plan.stage, scale, offsetX: (plan.home.width - plan.stage.width * scale) / 2 }
}

const stageFrameElement = ref<HTMLElement>()
const fullscreenAreaElement = ref<HTMLElement>()

/** Starts the next transition from the layout that the stage and the area have now, by making the browser commit it first. */
function commitFullscreenLayout() {
  stageFrameElement.value?.getBoundingClientRect()
  fullscreenAreaElement.value?.getBoundingClientRect()
}

/** Resolves when every transition that the latest layout change started on the stage and the area has ended. */
async function fullscreenTransitionsEnded() {
  await nextTick()
  const animations = [stageFrameElement.value, fullscreenAreaElement.value].flatMap(element => element?.getAnimations() ?? [])
  await Promise.all(animations.map(animation => animation.finished))
}

/**
 * Opens the fullscreen mode. A resize keeps the window's top left corner, and a glide keeps its size, so the content
 * never shifts against the window and the stage never blinks. The islands hide as soon as the mode starts.
 *
 * 1. The stage takes its fullscreen size, scaled to look unchanged, and the window grows from its top left to the size
 *    of the work area. The area starts with no width, so nothing on screen changes.
 * 2. The window glides to the top left of the work area while the stage and the area grow along the same curve. The
 *    area opens to the right along a slower curve and shows the island and the surface.
 *
 * The mode ends fully open or fully closed: any failed step rolls everything back through {@link leaveFullscreen}.
 */
async function expandToFullscreen() {
  try {
    const { bounds, workArea } = await enterFullscreenWindow()
    const plan = planFor(bounds, workArea)
    const { height } = FULLSCREEN_MOTION

    fullscreenMotion.value = false
    stageLayout.value = homeStageLayout(plan)
    fullscreenArea.value = { width: 0, height: bounds.height }
    await setFullscreenWindowBounds({ bounds: { x: bounds.x, y: bounds.y, width: workArea.width, height: workArea.height } })

    commitFullscreenLayout()
    // The island mounted with the area. Its place limits the surface width, so the stage reads it before it moves.
    fullscreenLayout.measureIsland()
    fullscreenMotion.value = 'open'
    stageLayout.value = { ...plan.stage, scale: 1, offsetX: fullscreenLayout.stageOffsetIn(workArea.width) }
    fullscreenArea.value = { width: workArea.width, height: workArea.height }
    await Promise.all([
      setFullscreenWindowBounds({ bounds: workArea, duration: height.duration, curve: height.curve }),
      fullscreenTransitionsEnded(),
    ])
    // Nothing moves now, so the stage follows a drag of the surface edge at once. It also takes the width of a drag
    // that ended during the transition.
    fullscreenMotion.value = false
    stageLayout.value = { ...plan.stage, scale: 1, offsetX: fullscreenLayout.stageOffsetIn(workArea.width) }
    fullscreen.settle('open')
  }
  catch (error) {
    console.error('[Main window fullscreen] Failed to open:', errorMessageFrom(error))
    await leaveFullscreen(`opening failed: ${errorMessageFrom(error) ?? 'unknown error'}`)
  }
}

/**
 * Closes the fullscreen mode. The area closes to the left while the window glides back and the stage shrinks, all
 * along the closing curve, then the window shrinks from its top left. The stage returns to its normal layout only
 * after that, because its scaled layout fits both window sizes.
 */
async function collapseFromFullscreen() {
  try {
    // The main process keeps the bounds that the window returns to, and they can change while the mode is open.
    const state = await getFullscreenWindowState()
    if (state) {
      const plan = planFor(state.home, state.workArea)
      const { close } = FULLSCREEN_MOTION
      commitFullscreenLayout()
      fullscreenMotion.value = 'close'
      stageLayout.value = homeStageLayout(plan)
      fullscreenArea.value = { width: 0, height: plan.home.height }
      await Promise.all([
        setFullscreenWindowBounds({ bounds: { ...plan.workArea, x: plan.home.x, y: plan.home.y }, ...close }),
        fullscreenTransitionsEnded(),
      ])

      await setFullscreenWindowBounds({ bounds: plan.home })
    }
    await exitFullscreenWindow({ reason: 'the user closed it' })
    clearFullscreenLayout()
    fullscreen.settle('closed')
  }
  catch (error) {
    console.error('[Main window fullscreen] Failed to close:', errorMessageFrom(error))
    await leaveFullscreen(`closing failed: ${errorMessageFrom(error) ?? 'unknown error'}`)
  }
}

/** Returns the stage to its normal layout and unmounts the area. */
function clearFullscreenLayout() {
  fullscreenMotion.value = false
  stageLayout.value = undefined
  fullscreenArea.value = undefined
}

/**
 * The way out after any failed step: the window and the stage return to their state before the mode, and it closes.
 * The main process restores its bounds and always on top, and does nothing when it was never in fullscreen mode.
 */
async function leaveFullscreen(reason: string) {
  clearFullscreenLayout()
  try {
    await exitFullscreenWindow({ reason })
  }
  catch (error) {
    console.error('[Main window fullscreen] Failed to restore the window:', errorMessageFrom(error))
  }
  finally {
    fullscreen.settle('closed')
  }
}

/**
 * Shows the fullscreen mode again when the page loads while the main window is still in it, after a reload for example.
 * The window covers the work area again, because a reload can stop it in the middle of a glide.
 */
async function resumeFullscreen() {
  try {
    const state = await getFullscreenWindowState()
    // The window decides. A route that names a surface while the window is not in the mode goes back to the main page.
    if (!state) {
      if (fullscreenSurfaceOf(router.currentRoute.value.path))
        await router.replace(fullscreenHostPages['main-window'])
      return
    }
    const plan = planFor(state.home, state.workArea)
    fullscreenMotion.value = false
    stageLayout.value = { ...plan.stage, scale: 1, offsetX: fullscreenLayout.stageOffsetIn(plan.workArea.width) }
    fullscreenArea.value = { width: plan.workArea.width, height: plan.workArea.height }
    await setFullscreenWindowBounds({ bounds: plan.workArea })
    await fullscreen.resume(state.surface ?? defaultFullscreenSurface)
  }
  catch (error) {
    console.error('[Main window fullscreen] Failed to show the mode again:', errorMessageFrom(error))
    await leaveFullscreen(`showing the mode again after a reload failed: ${errorMessageFrom(error) ?? 'unknown error'}`)
  }
}
onMounted(() => void resumeFullscreen())

watch(fullscreenPhase, (phase) => {
  if (phase === 'expanding')
    void expandToFullscreen()
  else if (phase === 'closing')
    void collapseFromFullscreen()
})

/**
 * Keeps the rendered fade state and Electron click-through state synchronized.
 *
 * Triggering workflow:
 *
 * {@link watch}
 *   -> `fade-on-hover reactive state change`
 *     -> {@link handleFadeOnHoverInteractionChange}
 *
 * Upstream:
 * - {@link isOutsideFor250Ms} and {@link isAroundWindowBorderFor250Ms}
 * - {@link isOutsideWindow}, {@link isTransparent}, and {@link isTransparentForMouseEvents}
 * - {@link controlsOverlayActive}, {@link fadeOnHoverEnabled}, {@link alwaysOnTop}, and {@link stagePaused}
 *
 * Downstream:
 * - {@link resolveFadeOnHoverInteraction}
 * - {@link setIgnoreMouseEvents}
 */
function handleFadeOnHoverInteractionChange() {
  // Keep the recovery button reachable when the stage cannot render its animation.
  if (stagePaused.value || fullscreenActive.value || stageError.value) {
    isIgnoringMouseEvents.value = false
    shouldFadeOnCursorWithin.value = false
    setIgnoreMouseEvents([false, { forward: true }])
    return
  }

  if (controlsOverlayActive.value || !outsideHearingStatus.value || !outsideAuthStatus.value) {
    // Portaled controls must receive clicks even outside the Island's bounds.
    isIgnoringMouseEvents.value = false
    shouldFadeOnCursorWithin.value = false
    setIgnoreMouseEvents([false, { forward: true }])
    return
  }

  // Entering counts at once and leaving keeps the region for the debounce window.
  // Waiting for the debounce on the way in would leave the button click-through for
  // 250ms, which the pixel hit test reads as blank canvas and passes to the app below.
  const insideControls = !isOutside.value || !isOutsideFor250Ms.value
  const nearBorder = isAroundWindowBorder.value || isAroundWindowBorderFor250Ms.value

  if (insideControls || nearBorder) {
    // Inside interactive controls or near resize border: do NOT ignore events
    isIgnoringMouseEvents.value = false
    shouldFadeOnCursorWithin.value = false
    setIgnoreMouseEvents([false, { forward: true }])
  }
  else {
    const interaction = resolveFadeOnHoverInteraction({
      alwaysOnTop: alwaysOnTop.value,
      cursorInsideWindow: !isOutsideWindow.value,
      // NOTICE:
      // On native Wayland the polled cursor position can stick stale (#2521),
      // and Electron's setIgnoreMouseEvents `forward` flag is unsupported on
      // Linux. A click-through window there never gets pointer events back,
      // so the controls menu can never open. Keep the window interactive.
      // Removal: reliable Wayland cursor reporting or Linux `forward` support.
      clickThroughAvailable: !isWayland.value,
      enabled: fadeOnHoverEnabled.value,
      pointerHeld: !!grabbedWindowSize.value,
      transparentForFade: isTransparent.value,
      transparentForPointer: isTransparentForMouseEvents.value,
    })

    isIgnoringMouseEvents.value = interaction.ignoreMouseEvents
    shouldFadeOnCursorWithin.value = interaction.fadeStage
    setIgnoreMouseEvents([interaction.ignoreMouseEvents, { forward: true }])
  }
}

watch(
  [outsideHearingStatus, outsideAuthStatus, isOutside, isOutsideFor250Ms, isPointerOverStageCanvas, isAroundWindowBorder, isAroundWindowBorderFor250Ms, isOutsideWindow, isTransparent, isTransparentForMouseEvents, controlsOverlayActive, fadeOnHoverEnabled, alwaysOnTop, stagePaused, isWayland, fullscreenActive, stageError, grabbedWindowSize],
  handleFadeOnHoverInteractionChange,
  { immediate: true },
)

const voice = useVoiceStore()
const voiceMessages = useVoiceMessagesStore()
const petInteractionActive = computed(() => voiceMessages.isRecording || voice.activeTurns.length > 0
  || (voice.state != null && voice.state.phase !== 'settled'))
const toolSelection = useToolSelectionStore()
// Spoken turns start in this window. They use the tools that the chat window composer grants.
onScopeDispose(voice.connectTools(() => toolSelection.requestTools))
const openInlay = useElectronEventaInvoke(electronOpenInlay)
useVoiceListening()
usePushToTalkShortcut()
// The inlay stays shown from startup and draws a capsule when any capture starts.
// This call shows it again after the user hid it. A failed begin never reaches `capturing`.
watch(
  () => voice.state?.phase === 'capturing',
  (capturing) => {
    if (capturing)
      void openInlay()
  },
)
watch(() => voice.error, (error) => {
  if (error)
    toast.error(error)
})
// A draft that the host is sending needs no inlay. A failed send clears `sending`, so the draft opens the inlay again.
watch(
  () => voice.drafts.filter(draft => !draft.sending).map(draft => `${draft.id}:${draft.rawText}`).join('\0'),
  (speechDrafts) => {
    if (speechDrafts)
      void openInlay()
  },
)
onMounted(() => {
  if (onboardingStore.needsOnboarding)
    openOnboarding()
})

const { t: translateCompanion } = useI18n({ useScope: 'global' })
</script>

<template>
  <div
    max-h="[100vh]"
    max-w="[100vw]"
    flex="~ col"
    relative z-2 h-full overflow-hidden rounded-xl
    transition="opacity duration-500 ease-in-out"
  >
    <div v-show="!settingsStore.streamerMode && !fullscreenActive" ref="hearingStatusElement" :class="['absolute bottom-3 left-1/2 z-30 w-fit -translate-x-1/2']">
      <HearingStatus align="center" />
    </div>
    <div v-show="!settingsStore.streamerMode && !fullscreenActive" ref="authStatusElement" :class="['absolute left-1/2 top-3 z-40 w-fit -translate-x-1/2']" />
    <!-- Stage is always in DOM so TresCanvas can measure dimensions -->
    <div
      :class="[
        'relative h-full w-full items-end gap-2',
        'transition-opacity duration-250 ease-in-out',
      ]"
    >
      <div
        ref="stageFrameElement"
        :style="stageFrameStyle"
        :class="[
          shouldFadeOnCursorWithin ? 'op-0' : 'op-100',
          'absolute',
          'top-0 left-0 w-full h-full',
          'overflow-hidden',
          'rounded-2xl',
          'transition-opacity duration-250 ease-in-out',
        ]"
      >
        <!--
          Every element that paints over the stage carries the opaque marker,
          so that the screen sampler does not read wow-companion's own colors as desktop
          light. ResourceStatusIsland marks its pill itself, because its root
          spans the whole stage width. Tooltips and dialogs need none: reka-ui
          portals them to the body and the mask finds them there. HoloCoupon
          never renders (v-if="false").
        -->
        <!-- These islands have no single root element for v-show, so a wrapper hides them while settings show. -->
        <div v-show="!fullscreenActive">
          <ResourceStatusIsland />
        </div>
        <ContextMenuRoot v-if="pet.pack" v-model:open="petMenuOpen">
          <ContextMenuTrigger as-child>
            <DshPetStage
              ref="widgetStageRef"
              v-model:state="componentStateStage"
              v-model:sleeping="petSleeping" v-model:facing="petFacing"
              :class="['h-full w-full flex-1']"
              :pack="pet.pack"
              class-relay
              random-when-idle
              :interaction-active="petInteractionActive"
              :speaking="petSpeech.speaking.value"
              :thinking="petSpeech.thinking.value"
              :emotion="petSpeech.emotion.value"
              :game-activity="petGameActivity"
              :animation="petAnimation"
              :scale="pet.scale"
              :paused="stagePaused"
              @error="handleStageRenderError"
              @reset="handleStageReset"
              @pointer-held="holdPetPointer"
              @drag-move="movePetWindow"
            />
          </ContextMenuTrigger>
          <ContextMenuPortal>
            <ContextMenuContent :collision-padding="4" :class="['z-9999 max-h-[calc(100dvh-0.5rem)] min-w-40 overflow-y-auto overscroll-contain rounded-xl border p-1 shadow-lg', 'border-neutral-200 bg-white text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white']">
              <ContextMenuItem :disabled="!pet.pack.animations.sleep?.length" :class="['cursor-pointer rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-primary-100 dark:data-[highlighted]:bg-primary-900 data-[disabled]:opacity-40']" @select="petSleeping = !petSleeping">
                {{ translateCompanion(petSleeping ? 'dsh-pet.wake' : 'dsh-pet.sleep') }}
              </ContextMenuItem>
              <ContextMenuItem :class="['cursor-pointer rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-primary-100 dark:data-[highlighted]:bg-primary-900']" @select="petFacing = petFacing === 'left' ? 'right' : 'left'">
                {{ translateCompanion('dsh-pet.flip') }}
              </ContextMenuItem>
              <ContextMenuItem :class="['cursor-pointer rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-primary-100 dark:data-[highlighted]:bg-primary-900']" @select="playRandomPetAction">
                {{ translateCompanion('dsh-pet.random') }}
              </ContextMenuItem>
              <ContextMenuItem :class="['cursor-pointer rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-primary-100 dark:data-[highlighted]:bg-primary-900']" @select="openPetChat()">
                {{ translateCompanion('dsh-pet.chat') }}
              </ContextMenuItem>
              <ContextMenuItem :class="['cursor-pointer rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-primary-100 dark:data-[highlighted]:bg-primary-900']" @select="blueAction({ type: 'week' })">
                {{ translateCompanion('wow-companion.blue-posts.menu') }}
              </ContextMenuItem>
              <ContextMenuItem :class="['cursor-pointer rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-primary-100 dark:data-[highlighted]:bg-primary-900']" @select="openSettings({ route: '/settings/wow-adventure' })">
                {{ translateCompanion('wow-adventure.title') }}
              </ContextMenuItem>
              <ContextMenuItem :class="['cursor-pointer rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-primary-100 dark:data-[highlighted]:bg-primary-900']" @select="openSettings({ route: '/settings/wow-journal' })">
                {{ translateCompanion('wow-companion.journal.title') }}
              </ContextMenuItem>
              <ContextMenuItem :class="['cursor-pointer rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-primary-100 dark:data-[highlighted]:bg-primary-900']" @select="openSettings({ route: '/settings/models' })">
                {{ translateCompanion('dsh-pet.settings') }}
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenuPortal>
        </ContextMenuRoot>
        <div v-if="stageError || pet.failed || (pet.initialized && !pet.pack)" role="alert" :class="['absolute left-4 right-4 top-12 z-50 rounded-xl border border-red-300 bg-white/95 p-4 text-sm dark:bg-neutral-900/95']">
          <p>{{ translateCompanion(pet.pack || pet.failed ? 'dsh-pet.preview-error' : 'dsh-pet.missing') }}</p>
          <button type="button" :class="['mt-2 rounded-lg bg-primary-100 px-3 py-2 dark:bg-primary-900']" @click="openSettings({ route: '/settings/models' })">
            {{ translateCompanion('dsh-pet.settings') }}
          </button>
        </div>
        <WowAdventureBubble
          v-if="currentPetPlayer && stageMounted"
          :state="currentPetPlayer"
          :quiet="() => !currentPetPlayer || wowCompanion.adventureQuiet(currentPetPlayer.game)"
          :occupied="!!(equipmentPrompt || chatterCaption || speechCaption || isLoading || petSleeping)"
          @open="openSettings({ route: `/settings/wow-adventure?game=${currentPetPlayer?.game}` })"
        />
        <SpeechCaptionBubble
          :text="equipmentPrompt?.text ?? (chatterCaption || speechCaption)"
        />
        <HoloCoupon />
        <div v-show="!fullscreenActive">
          <ControlsIslandRoot :frozen="controlsIslandInteractionActive">
            <ControlsIsland
              ref="controlsIslandRef"
              :cursor-away="cursorAwayFromWindow"
              :native-move="isWayland || !stageMounted || !!stageError"
              :[stageOpaqueAttribute]="true"
              @interaction-change="controlsIslandInteractionActive = $event"
              @move-handle-press="widgetStageRef?.beginWindowDrag($event)"
            />
          </ControlsIslandRoot>
        </div>
      </div>
    </div>
    <!-- Loading overlay sits on top, does not hide the stage -->
    <div v-show="isLoading" class="absolute left-0 top-0 z-99 h-full w-full flex cursor-grab items-center justify-center overflow-hidden">
      <div
        :class="[
          'absolute h-24 w-full overflow-hidden rounded-xl',
          'flex items-center justify-center',
          'bg-white/80 dark:bg-neutral-950/80',
          'backdrop-blur-md',
        ]"
      >
        <div
          :class="[
            'drag-region',
            'absolute left-0 top-0',
            'h-full w-full flex items-center justify-center',
            'text-1.5rem text-primary-600 dark:text-primary-400 font-normal',
            'select-none',
            'animate-flash animate-duration-5s',
          ]"
          style="animation-iteration-count: infinite"
        >
          <span>{{ translateCompanion('companion-extra.loading-b04ba4') }}</span>
        </div>
      </div>
    </div>
  </div>
  <Transition
    enter-active-class="transition-opacity duration-250"
    enter-from-class="opacity-0"
    enter-to-class="opacity-100"
    leave-active-class="transition-opacity duration-250"
    leave-from-class="opacity-100"
    leave-to-class="opacity-0"
  >
    <div
      v-if="false"
      class="absolute left-0 top-0 z-99 h-full w-full flex cursor-grab items-center justify-center overflow-hidden drag-region"
    >
      <div
        class="absolute h-32 w-full flex items-center justify-center overflow-hidden rounded-xl"
        bg="white/80 dark:neutral-950/80" backdrop-blur="md"
      >
        <div class="wall absolute top-0 h-8" />
        <div
          :class="[
            'absolute left-0 top-0 h-full w-full',
            'flex items-center justify-center',
            'animate-flash animate-duration-5s',
            'select-none text-1.5rem text-primary-400 font-normal drag-region',
          ]"
          style="animation-iteration-count: infinite"
        >
          <span>{{ translateCompanion('companion-extra.drag-here-to-move-dc8629') }}</span>
        </div>
        <div class="wall absolute bottom-0 h-8 drag-region" />
      </div>
    </div>
  </Transition>
  <Transition
    enter-active-class="transition-opacity duration-250 ease-in-out"
    enter-from-class="opacity-50"
    enter-to-class="opacity-100"
    leave-active-class="transition-opacity duration-250 ease-in-out"
    leave-from-class="opacity-100"
    leave-to-class="opacity-50"
  >
    <div v-if="(isAroundWindowBorder || isAroundWindowBorderFor250Ms) && !isLoading && !fullscreenActive" class="pointer-events-none absolute left-0 top-0 z-999 h-full w-full">
      <div
        :class="[
          'b-primary/50',
          'h-full w-full animate-flash animate-duration-3s animate-count-infinite b-4 rounded-2xl',
        ]"
      />
    </div>
  </Transition>
  <!--
    The fullscreen mode of the main window. Nothing of it mounts until it opens. Two layers share the size of the area:
    the backdrop under the stage, and the island and the surface over it. Their content keeps its final layout from
    the bottom left, so it shows from left to right as the area grows.
  -->
  <div
    v-if="fullscreenAreaStyle"
    ref="fullscreenAreaElement"
    :style="fullscreenAreaStyle"
    :class="['fixed left-0 top-0 z-1 overflow-hidden']"
  >
    <FullscreenBackdrop />
  </div>
  <div
    v-if="fullscreenAreaStyle"
    :style="fullscreenAreaStyle"
    :class="['pointer-events-none fixed left-0 top-0 z-3 overflow-hidden']"
  >
    <FullscreenOverlay />
  </div>
</template>

<style scoped>
@keyframes wall-move {
  0% {
    transform: translateX(calc(var(--wall-width) * -2));
  }
  100% {
    transform: translateX(calc(var(--wall-width) * 1));
  }
}

.wall {
  --at-apply: text-primary-300;

  --wall-width: 8px;
  animation: wall-move 1s linear infinite;
  background-image: repeating-linear-gradient(
    45deg,
    currentColor,
    currentColor var(--wall-width),
    #ff00 var(--wall-width),
    #ff00 calc(var(--wall-width) * 2)
  );
  width: calc(100% + 4 * var(--wall-width));
}
</style>

<route lang="yaml">
meta:
  layout: stage
</route>
