import type { Ref } from 'vue'

import type { CompanionState } from '../../shared/wow-companion'

import { safeParse } from 'valibot'
import { onScopeDispose, watch } from 'vue'

import { dshPetClassSelectionSchema } from '../../shared/wow-class-pets'
import { useDshPetStore } from '../stores/dsh-pet'
import { hasFreshCompanionObservation } from '../utils/wow-companion-observation'

/** The main stage follows one live login and retries unfinished class assets every thirty seconds. */
export function useWowClassPet(playerState: Readonly<Ref<CompanionState | undefined>>) {
  const pet = useDshPetStore()
  let identity = ''
  let attemptedAt: number | undefined
  let checking = false
  let disposed = false

  async function synchronize() {
    const state = playerState.value
    const now = Date.now()
    if (disposed || !state || !hasFreshCompanionObservation(state, now))
      return
    const snapshot = state.bridge.snapshot
    const selection = safeParse(dshPetClassSelectionSchema, { classToken: snapshot.class })
    if (!selection.success || !snapshot.account || !snapshot.guid || !snapshot.session)
      return
    const observedIdentity = JSON.stringify([state.game, snapshot.account, snapshot.guid, snapshot.session, selection.output.classToken])
    if (identity !== observedIdentity) {
      identity = observedIdentity
      attemptedAt = undefined
    }
    if (checking || pet.busy
      || (attemptedAt !== undefined && now - attemptedAt < 30_000)) {
      return
    }
    checking = true
    attemptedAt = now
    const requestedIdentity = identity
    try {
      await pet.initialize()
      // Startup reads finish before selection. A different login supersedes the pending attempt.
      if (disposed || requestedIdentity !== identity || !playerState.value
        || !hasFreshCompanionObservation(playerState.value, Date.now())) {
        return
      }
      await pet.selectClass(selection.output)
    }
    finally {
      checking = false
      if (!disposed && requestedIdentity !== identity)
        void synchronize()
    }
  }

  watch([playerState, () => pet.busy], () => void synchronize(), { immediate: true })
  const timer = setInterval(() => void synchronize(), 1000)
  onScopeDispose(() => {
    disposed = true
    clearInterval(timer)
  })
}
