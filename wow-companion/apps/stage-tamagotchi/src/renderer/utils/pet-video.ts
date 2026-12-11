/** Owns one decoded WebM and its same-origin URL so the stage can read canvas alpha. */
export class PetVideo {
  private constructor(readonly video: HTMLVideoElement, private readonly url: string) {}

  static async open(media: Blob, loop: boolean, signal: AbortSignal) {
    signal.throwIfAborted()
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.loop = loop
    const clip = new PetVideo(video, URL.createObjectURL(media))
    try {
      await new Promise<void>((resolve, reject) => {
        const aborted = () => reject(signal.reason)
        signal.addEventListener('abort', aborted, { once: true })
        video.onloadeddata = () => {
          signal.removeEventListener('abort', aborted)
          resolve()
        }
        video.onerror = () => {
          signal.removeEventListener('abort', aborted)
          reject(new Error(video.error?.message || 'Pet WebM could not be decoded'))
        }
        video.src = clip.url
      })
      video.onloadeddata = null
      video.onerror = null
      return clip
    }
    catch (error) {
      clip.close()
      throw error
    }
  }

  close() {
    this.video.onloadeddata = null
    this.video.onerror = null
    this.video.pause()
    this.video.removeAttribute('src')
    this.video.load()
    URL.revokeObjectURL(this.url)
  }
}
