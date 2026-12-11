import type { Ref } from 'vue'

import type { DshPetGameActivity } from '../../shared/dsh-pet'
import type { CompanionState } from '../../shared/wow-companion'

import { onScopeDispose, shallowRef, watch } from 'vue'

import { hasFreshCompanionObservation } from '../utils/wow-companion-observation'

/** AFK needs an explicit return. Campfire animation stops when the current buff becomes unavailable. */
export function useWowPetActivity(playerState: Readonly<Ref<CompanionState | undefined>>) {
  const activity = shallowRef<DshPetGameActivity>()

  function observe() {
    const state = playerState.value
    if (!state || !hasFreshCompanionObservation(state, Date.now())) {
      activity.value = undefined
      return
    }
    const snapshot = state.bridge.snapshot
    if (!snapshot.account || !snapshot.guid || !snapshot.session) {
      activity.value = undefined
      return
    }
    const identity = JSON.stringify([state.game, snapshot.account, snapshot.guid, snapshot.session])
    const previous = activity.value?.identity === identity ? activity.value : undefined
    const afk = typeof snapshot.afk === 'boolean' ? snapshot.afk : previous?.afk
    const campfire = typeof snapshot.campfire === 'boolean' ? snapshot.campfire : undefined
    if (previous && previous.afk === afk && previous.campfire === campfire)
      return
    activity.value = { identity, afk, campfire }
  }

  watch(playerState, observe, { immediate: true })
  const timer = setInterval(observe, 1000)
  onScopeDispose(() => clearInterval(timer))
  return activity
}
