import type { DshPetPack } from '../../shared/dsh-pet'

import { loadPetAnimation } from './dsh-pet-animation'
import { PetVideo } from './pet-video'

/** The previous class loses its asset URLs when the next class takes over. Keep only its compressed run clip. */
export function preloadClassRun(pack: DshPetPack, lifetime: AbortSignal) {
  if (!pack.id.startsWith('wow-class-'))
    return
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(2500)])
  const media = loadPetAnimation(pack, '侧身急躁跑', signal).catch(() => undefined)
  return { id: pack.id, media }
}

type ClassRun = NonNullable<ReturnType<typeof preloadClassRun>>

function progress(time: number, start: number, duration: number) {
  return Math.max(0, Math.min(1, (time - start) / duration))
}

/** Both runners use the same stage clock. The incoming pet replays its opening turn backwards to face the player. */
export class PetClassRelay {
  private readonly turn: HTMLCanvasElement[] = []
  private lastPoseTime = -1
  elapsed = 0

  private constructor(private readonly outgoing: PetVideo, private readonly incoming: PetVideo) {}

  /** A failed run clip leaves the stage free to fade directly into the prepared idle clip. */
  static async open(from: ClassRun, to: ClassRun, signal: AbortSignal) {
    const [first, second] = await Promise.all([from.media, to.media])
    if (!first || !second || signal.aborted)
      return
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(2000)])
    const [oldClip, newClip] = await Promise.allSettled([
      PetVideo.open(first, false, deadline),
      PetVideo.open(second, false, deadline),
    ])
    if (oldClip.status === 'fulfilled' && newClip.status === 'fulfilled' && !deadline.aborted)
      return new PetClassRelay(oldClip.value, newClip.value)
    if (oldClip.status === 'fulfilled')
      oldClip.value.close()
    if (newClip.status === 'fulfilled')
      newClip.value.close()
  }

  get finished() {
    return this.elapsed >= 2100 || !!this.outgoing.video.error || !!this.incoming.video.error
  }

  get idleWeight() {
    return progress(this.elapsed, 1950, 150)
  }

  setPaused(paused: boolean) {
    for (const { video } of [this.outgoing, this.incoming]) {
      if (paused) {
        video.pause()
        continue
      }
      void video.play().catch((error) => {
        if (error?.name !== 'AbortError')
          this.elapsed = 2100
      })
    }
  }

  close() {
    this.outgoing.close()
    this.incoming.close()
    this.turn.length = 0
  }

  private rememberTurn() {
    const video = this.incoming.video
    if (video.currentTime > 0.45 || video.currentTime - this.lastPoseTime < 1 / 30 || this.turn.length >= 12)
      return
    this.lastPoseTime = video.currentTime
    const pose = document.createElement('canvas')
    pose.width = video.videoWidth
    pose.height = video.videoHeight
    const context = pose.getContext('2d')
    if (context) {
      context.drawImage(video, 0, 0)
      this.turn.push(pose)
    }
  }

  /** Keep the trail below the alpha threshold for desktop clicks. */
  private footfalls(context: CanvasRenderingContext2D, x: number, y: number, scale: number, strength: number) {
    context.save()
    context.translate(x, y)
    context.scale(scale, scale)
    context.globalAlpha *= 0.12 * strength
    context.fillStyle = '#ffe1ac'
    context.beginPath()
    for (let i = 0; i < 7; i++) {
      const phase = (i / 7 + this.elapsed / 440) % 1
      const dx = 52 + phase * 97
      const dy = -11 - phase * 19 - (i % 3) * 6
      const size = 4.5 - 3 * phase
      context.moveTo(dx, dy - size)
      context.lineTo(dx + 2 * size, dy)
      context.lineTo(dx, dy + size)
      context.lineTo(dx - 2 * size, dy)
      context.closePath()
    }
    context.fill()
    context.restore()
  }

  /** Slide beyond the transparent margins even when the character scale differs from the window scale. */
  draw(context: CanvasRenderingContext2D, width: number, height: number) {
    const { canvas } = context
    const left = (canvas.width - width) / 2
    const top = (canvas.height - height) / 2
    const distance = canvas.width / 2 + width * 0.26
    const exit = progress(this.elapsed, 240, 1060) ** 1.77
    const arrival = (1 - progress(this.elapsed, 190, 1400)) ** 1.77
    if (exit < 1) {
      this.footfalls(context, canvas.width / 2 - distance * exit, top + height, width / 504, progress(this.elapsed, 260, 320))
      context.drawImage(this.outgoing.video, left - distance * exit, top, width, height)
    }
    if (this.elapsed <= 450)
      this.rememberTurn()
    if (arrival < 1) {
      this.footfalls(context, canvas.width / 2 + distance * arrival, top + height, width / 504, 1 - progress(this.elapsed, 1340, 410))
      const turn = progress(this.elapsed, 1650, 410)
      const pose = this.turn[Math.round((1 - turn) * (this.turn.length - 1))]
      const image = turn > 0 && pose ? pose : this.incoming.video
      context.drawImage(image, left + distance * arrival, top, width, height)
    }
  }
}
