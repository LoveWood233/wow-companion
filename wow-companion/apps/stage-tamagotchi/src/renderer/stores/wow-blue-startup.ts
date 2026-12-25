import type { BlueBrief, BluePersonal, BluePlayer } from '../../shared/wow-blue-posts'
import type { CompanionState, Snapshot } from '../../shared/wow-companion'

import { hasFreshCompanionObservation } from '../utils/wow-companion-observation'

export function liveBluePlayer(state: CompanionState | undefined, now: number) {
  if (!state || !hasFreshCompanionObservation(state, now) || state.bridge.needsProfile)
    return
  const { connection, snapshot } = state.bridge
  if (connection && (connection.phase !== 'connected' || connection.reason || connection.consecutive < 3))
    return
  if (!snapshot.account || !snapshot.guid || !snapshot.session || !snapshot.class || !snapshot.name.trim())
    return
  const player: BluePlayer = { name: snapshot.name.trim(), token: snapshot.class, game: state.game }
  const key = JSON.stringify([state.game, snapshot.account, snapshot.guid, snapshot.loginId ?? snapshot.session, player.token, player.name])
  return { player, key, snapshot }
}

function alreadyLoggedIn(snapshot: Snapshot, startedAt: number) {
  // The bundled addons use server seconds, uptime and a random suffix. Other
  // clients with opaque login IDs rely on the bounded startup observation.
  const stamp = /^(\d{10})-\d+-\d+$/.exec(snapshot.loginId ?? snapshot.session)
  return !stamp || Number(stamp[1]) * 1000 <= startedAt
}

export function shortBlueChange(personal: BluePersonal) {
  const lines = personal.changes.map(text => text.replace(/[<>\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean)
  const max = personal.source === 'china' ? 88 : 176
  const first = lines.find(line => line.length <= max && /\d/.test(line)) ?? lines.find(line => line.length <= max) ?? lines[0]
  if (!first || first.length <= max)
    return first ?? ''
  const sentence = first.match(/^.+?[。！？]|^.+?[.!?](?=\s|$)/)?.[0]
  if (sentence && sentence.length <= max)
    return sentence
  const segment = first.slice(0, max).replace(/[\s，、,；;][^\s，、,；;]*$/, '')
  return `${segment.length > max / 2 ? segment : first.slice(0, max)}…`
}

export interface BlueReminder {
  key: string
  receipt: string
  expiresAt: number
  personal: BluePersonal
}

/** Only the main stage can announce. Every identity change also refreshes open reports. */
export class BlueStartup {
  private identity = ''
  private generation = 0
  private retryAt = 0
  private issued = false
  private pending?: BlueReminder

  constructor(private readonly report: (player: BluePlayer | null) => Promise<BlueBrief | null | undefined>) {}

  observe(live: ReturnType<typeof liveBluePlayer>, now: number) {
    const key = live?.key ?? ''
    if (key === this.identity && (!this.retryAt || now < this.retryAt))
      return
    const revision = ++this.generation
    this.identity = key
    this.retryAt = 0
    this.pending = undefined
    void this.report(live?.player ?? null).then((brief) => {
      if (!brief || !live || this.issued || revision !== this.generation || !alreadyLoggedIn(live.snapshot, brief.startedAt))
        return
      const { personal, fingerprint, startedAt } = brief
      if (personal.token !== live.player.token || personal.game !== live.player.game || personal.name !== live.player.name)
        return
      this.pending = {
        key,
        receipt: JSON.stringify([personal.game, live.snapshot.account, live.snapshot.guid, fingerprint]),
        expiresAt: startedAt + 180000,
        personal,
      }
    }).catch(() => {
      if (revision === this.generation)
        this.retryAt = now + 3000
    })
  }

  ready(live: ReturnType<typeof liveBluePlayer>, seen: string[], now: number) {
    const item = this.pending
    if (!item || !live || live.key !== item.key || this.issued)
      return
    if (now >= item.expiresAt || seen.includes(item.receipt)) {
      this.pending = undefined
      return
    }
    if (!live.snapshot.combat && !live.snapshot.dead && !live.snapshot.afk)
      return item
  }

  delivered() {
    this.issued = true
    this.pending = undefined
  }

  reset() {
    this.observe(undefined, Date.now())
  }
}
