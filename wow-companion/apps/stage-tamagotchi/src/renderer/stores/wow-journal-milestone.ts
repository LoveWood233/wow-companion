import type { Snapshot } from '../../shared/wow-companion'

/** Reconnects and combat-counter changes start a new ten-second observation window. */
export class PromotionCalmPeriod {
  private identity = ''
  private observed = 0
  private calmSince = 0
  private battles?: number

  observe(snapshot: Snapshot | undefined, now: number) {
    if (!snapshot?.online || !snapshot.loginId) {
      this.identity = ''
      return false
    }
    const identity = JSON.stringify([snapshot.account, snapshot.guid, snapshot.loginId])
    if (this.identity !== identity || this.battles !== snapshot.combatEnds || this.observed > now
      || now - this.observed > 5000 || snapshot.combat || snapshot.dead) {
      this.calmSince = now
    }
    this.identity = identity
    this.battles = snapshot.combatEnds
    this.observed = now
    return !snapshot.combat && !snapshot.dead && now - this.calmSince >= 10_000
  }
}
