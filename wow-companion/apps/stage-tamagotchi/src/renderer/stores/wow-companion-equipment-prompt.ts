import type { CompanionState, GameVersion, Snapshot } from '../../shared/wow-companion'
import type { EquipmentComparison } from '../../shared/wow-companion-equipment-comparisons'
import type { EquipmentOffer } from '../../shared/wow-companion-equipment-offer'

import { assessEquipment } from '../../shared/wow-companion-equipment-comparisons'
import { hasFreshCompanionObservation } from '../utils/wow-companion-observation'

/** One desktop notice. Only a verified game offer can expose an equipment choice. */
export interface EquipmentPrompt {
  id: string
  text: string
  phase: 'speaking' | 'notice' | 'review'
  deadline: number | null
}

/** The voice host owns audio. Stop resolves after this specific turn becomes silent. */
export interface EquipmentPromptPlayback {
  turnId: string
  done: Promise<unknown>
  stop: () => Promise<unknown>
}

/** Platform speech, chat activity, localization, and presentation belong to the mounted desktop host. */
export interface EquipmentPromptHost {
  publish: (prompt: EquipmentPrompt | null) => void
  /** Checks the latest character before each tick, including during another profile's update. */
  currentPlayer: (game: GameVersion, snapshot: Snapshot) => boolean
  sessionId: () => string | undefined
  busy: (ownedTurnId?: string) => boolean
  muted: () => boolean
  equipmentMode?: (game: GameVersion, snapshot: Snapshot) => 'voice' | 'caption' | 'silent'
  message: (offer: EquipmentOffer, comparison: EquipmentComparison, understated: boolean) => string
  review: (comparison: EquipmentComparison) => string
  speak: (sessionId: string, text: string) => EquipmentPromptPlayback
}

interface Candidate {
  game: GameVersion
  offer?: EquipmentOffer
  expiresAt: number
  comparison: EquipmentComparison
  key: string
  identity: string
  muted: boolean
  understated?: boolean
}

interface ActivePrompt extends Candidate {
  sessionId: string | undefined
  view: EquipmentPrompt
  playback?: EquipmentPromptPlayback
  speechDeadline: number
  stopping: boolean
}

/**
 * One mounted desktop owns suggestions across both games. Observations never send commands to the game.
 * Each character session retains an offered-ID watermark. Consumed suggestions cannot replay.
 */
export class EquipmentPromptController {
  private readonly states = new Map<GameVersion, CompanionState>()
  private readonly waiting = new Set<string>()
  private readonly seen = new Map<string, number>()
  private readonly reviewed = new Map<string, number>()
  private readonly announced = new Set<string>()
  private current: ActivePrompt | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private stoppingAudio = 0

  constructor(private readonly host: EquipmentPromptHost) {}

  /** A valid waiting suggestion reserves priority over background companion speech. */
  get hasPending() {
    return !!this.current || this.waiting.size > 0
  }

  /** The owner supplies fresh bridge state. Missing or invalid observations cancel their pending suggestions. */
  observe(game: GameVersion, state: CompanionState) {
    this.states.set(game, state)
    const bridge = state.bridge
    const player = bridge?.snapshot
    if (!state.settings.lootUpgrades && bridge && player && state.game === game) {
      // The three streams can arrive in any order. Re-enabling alerts must not replay a disabled pickup.
      const identity = JSON.stringify([game, player.session, player.guid])
      const offer = bridge.equipmentOffer
      let through = this.seen.get(identity) ?? 0
      if (offer?.s === player.session && offer.g === player.guid)
        through = Math.max(through, offer.id)
      for (const record of [...bridge.equipmentComparisons, ...bridge.equipment ?? []]) {
        if (record.guid === player.guid && record.session === player.session)
          through = Math.max(through, record.id)
      }
      this.seen.set(identity, through)
    }
    this.tick()
  }

  unavailable(game: GameVersion) {
    this.states.delete(game)
    this.tick()
  }

  /** Stop releases observations and owned audio. Remembered IDs survive a later restart of the same host. */
  stop() {
    this.states.clear()
    this.waiting.clear()
    clearTimeout(this.timer)
    this.timer = undefined
    this.dismiss()
  }

  private candidate(game: GameVersion, now: number): Candidate | undefined {
    const state = this.states.get(game)
    const bridge = state?.bridge
    const snapshot = bridge?.snapshot
    const offer = bridge?.equipmentOffer
    if (!state || !state.settings.lootUpgrades || state.game !== game || !hasFreshCompanionObservation(state, now) || !state.settings.enabled || state.error || !bridge || bridge.error
      || bridge.equipmentOfferError || bridge.equipmentComparisonError || bridge.status !== 'live' || bridge.source !== 'screen'
      || !snapshot?.online || !this.host.currentPlayer(game, snapshot) || snapshot.combat || snapshot.dead || !offer || offer.st !== 'ready'
      || offer.s !== snapshot.session || offer.g !== snapshot.guid || offer.until * 1000 <= now) {
      return
    }
    const comparison = bridge.equipmentComparisons.find(value => value.id === offer.id && value.session === offer.s && value.guid === offer.g)
    if (!comparison || comparison.v !== 2 || comparison.class !== snapshot.class
      || (snapshot.profileObservedAt === undefined && comparison.spec !== snapshot.spec)
      || comparison.slot !== offer.slot || comparison.candidate.itemID !== offer.item || comparison.candidate.itemLevel !== offer.il
      || comparison.current?.itemID !== offer.old || comparison.current.itemLevel !== offer.ol) {
      return
    }
    if (assessEquipment(comparison).verdict !== 'upgrade')
      return
    const identity = JSON.stringify([game, offer.s, offer.g])
    const mode = this.host.equipmentMode?.(game, snapshot) ?? 'voice'
    return { game, offer, comparison, identity, key: JSON.stringify([game, offer.s, offer.g, offer.id]), expiresAt: offer.until * 1000, muted: state.settings.muted || mode !== 'voice', understated: mode !== 'voice' }
  }

  private candidates(game: GameVersion, now: number): Candidate[] {
    const offered = this.candidate(game, now)
    const candidates = offered ? [offered] : []
    const state = this.states.get(game)
    if (!state || !state.settings.lootUpgrades || state.game !== game || !hasFreshCompanionObservation(state, now))
      return candidates
    const { bridge } = state
    const snapshot = bridge.snapshot
    if (snapshot.combat || snapshot.dead || !this.host.currentPlayer(game, snapshot)
      || bridge.equipmentError || bridge.equipmentComparisonError) {
      return candidates
    }

    // A confirmed upgrade can arrive without an offer when in-game confirmation is disabled.
    for (const comparison of [...bridge.equipmentComparisons].sort((a, b) => b.id - a.id)) {
      if (comparison.v !== 2 || comparison.session !== snapshot.session || comparison.guid !== snapshot.guid
        || comparison.class !== snapshot.class || (snapshot.profileObservedAt === undefined && comparison.spec !== snapshot.spec)
        || comparison.observedAt * 1000 > now + 5000 || now - comparison.observedAt * 1000 > 180_000
        || !comparison.current || comparison.candidate.itemLevel < comparison.current.itemLevel
        || bridge.equipmentOffer?.id === comparison.id) {
        continue
      }
      const acquired = bridge.equipment?.some(item => item.source === 'bag_added' && item.id === comparison.id
        && item.session === comparison.session && item.guid === comparison.guid
        && item.itemID === comparison.candidate.itemID && item.observedAt === comparison.observedAt)
      if (!acquired || assessEquipment(comparison).verdict !== 'upgrade')
        continue
      const identity = JSON.stringify([game, comparison.session, comparison.guid])
      if (comparison.id <= (this.seen.get(identity) ?? 0))
        continue
      const mode = this.host.equipmentMode?.(game, snapshot) ?? 'voice'
      if (mode === 'silent') {
        this.reviewed.set(identity, Math.max(this.reviewed.get(identity) ?? 0, comparison.id))
        continue
      }
      candidates.push({ game, comparison, identity, key: JSON.stringify([game, comparison.session, comparison.guid, comparison.id]), expiresAt: comparison.observedAt * 1000 + 180_000, muted: state.settings.muted || mode === 'caption' })
    }
    return candidates
  }

  private tick() {
    clearTimeout(this.timer)
    this.timer = undefined
    const now = Date.now()
    const current = this.current
    if (current) {
      const observed = this.candidates(current.game, now).find(candidate => candidate.key === current.key)
      const actionable = !current.offer && [...this.states.keys()].some((game) => {
        const candidate = this.candidate(game, now)
        return candidate && !this.announced.has(candidate.key) && candidate.comparison.id > (this.seen.get(candidate.identity) ?? 0)
      })
      if (!observed || observed.key !== current.key || (current.sessionId !== undefined && this.host.sessionId() !== current.sessionId)
        || actionable || this.host.busy(current.playback?.turnId)) {
        this.dismiss()
      }
      else if (current.view.phase === 'speaking' && !current.stopping
        && (now >= current.speechDeadline || observed.muted || this.host.muted())) {
        this.finishSilently(current)
      }
      else if (current.stopping && now >= current.speechDeadline + 5000) {
        this.dismiss()
      }
      else if (current.view.deadline !== null && now >= current.view.deadline) {
        this.dismiss()
      }
    }

    const candidates = [...this.states.keys()].flatMap(game => this.candidates(game, now)).sort((first, second) => Number(!!second.offer) - Number(!!first.offer))
    const validKeys = new Set(candidates.map(candidate => candidate.key))
    for (const key of this.waiting.keys()) {
      if (!validKeys.has(key))
        this.waiting.delete(key)
    }
    if (!this.current && !this.stoppingAudio) {
      for (const candidate of candidates) {
        const seen = candidate.offer ? this.seen : this.reviewed
        if (this.announced.has(candidate.key) || candidate.comparison.id <= (seen.get(candidate.identity) ?? 0))
          continue
        this.waiting.add(candidate.key)
        if (candidate.expiresAt - now < 10_000) {
          this.consume(candidate)
          continue
        }
        const sessionId = this.host.sessionId()
        if (this.host.busy())
          continue
        this.begin(candidate, sessionId, now)
        break
      }
    }
    if (this.current || this.waiting.size)
      this.timer = setTimeout(() => this.tick(), 100)
  }

  private consume(candidate: Candidate) {
    // Informational reviews cannot consume an earlier game offer that is still crossing the pixel transport.
    const seen = candidate.offer ? this.seen : this.reviewed
    seen.set(candidate.identity, Math.max(seen.get(candidate.identity) ?? 0, candidate.comparison.id))
    this.waiting.delete(candidate.key)
  }

  private begin(candidate: Candidate, sessionId: string | undefined, now: number) {
    this.consume(candidate)
    // A late offer for the same acquisition cannot repeat the alert. Other pending offers retain their own IDs.
    this.announced.add(candidate.key)
    if (this.announced.size > 64)
      this.announced.delete(this.announced.values().next().value!)
    const current: ActivePrompt = {
      ...candidate,
      sessionId,
      view: { id: candidate.key, text: candidate.offer ? this.host.message(candidate.offer, candidate.comparison, !!candidate.understated) : this.host.review(candidate.comparison), phase: 'speaking', deadline: null },
      // Slow speech synthesis still leaves ten seconds for a valid in-game offer.
      speechDeadline: Math.min(now + 120_000, candidate.expiresAt - 10_000),
      stopping: false,
    }
    this.current = current
    this.host.publish(current.view)
    if (!sessionId || candidate.muted || this.host.muted()) {
      this.finishNotice(current)
      return
    }
    try {
      current.playback = this.host.speak(sessionId, current.view.text)
      void current.playback.done.then(() => this.finishNotice(current), () => this.finishSilently(current))
    }
    catch {
      // Optional speech cannot block the visible suggestion or its manual confirmation inside the game.
      this.finishNotice(current)
    }
  }

  private finishNotice(current: ActivePrompt) {
    if (this.current !== current || current.stopping || current.view.phase !== 'speaking')
      return
    const candidate = this.candidates(current.game, Date.now()).find(candidate => candidate.key === current.key)
    if (!candidate || candidate.key !== current.key || (current.sessionId !== undefined && this.host.sessionId() !== current.sessionId)
      || this.host.busy(current.playback?.turnId) || candidate.expiresAt - Date.now() < 10_000) {
      this.dismiss()
      return
    }
    current.playback = undefined
    current.view = { ...current.view, phase: current.offer ? 'notice' : 'review', deadline: Date.now() + 3000 }
    this.host.publish(current.view)
  }

  private finishSilently(current: ActivePrompt) {
    if (this.current !== current || current.stopping || current.view.phase !== 'speaking')
      return
    current.stopping = true
    if (!current.playback) {
      current.stopping = false
      this.finishNotice(current)
      return
    }
    // A failed synthesis or deadline first stops owned audio before the subtitle grace period.
    this.stoppingAudio++
    const playback = current.playback
    void Promise.resolve().then(() => playback.stop()).then(() => {
      current.stopping = false
      this.finishNotice(current)
    }, () => {
      if (this.current === current)
        this.dismiss()
    }).finally(() => {
      this.stoppingAudio--
      this.tick()
    })
  }

  private dismiss() {
    const current = this.current
    this.current = undefined
    if (!current)
      return
    this.host.publish(null)
    if (current.playback && !current.stopping) {
      this.stoppingAudio++
      const playback = current.playback
      void Promise.resolve().then(() => playback.stop()).catch(() => {}).finally(() => {
        this.stoppingAudio--
        this.tick()
      })
    }
  }
}
