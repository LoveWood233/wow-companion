import type { DshPetConfigure, DshPetLibraryState } from '../../shared/dsh-pet-library'
import type { DshPetClassSelection } from '../../shared/wow-class-pets'

import { useElectronEventaContext, useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { defineStore } from 'pinia'
import { parse } from 'valibot'
import { computed, onScopeDispose, ref, shallowRef } from 'vue'

import { dshPetLibraryStateSchema } from '../../shared/dsh-pet-library'
import { dshPetChanged, dshPetConfigure, dshPetGet, dshPetSelectClass } from '../../shared/eventa/dsh-pet'

export const useDshPetStore = defineStore('dsh-pet', () => {
  const context = useElectronEventaContext()
  const get = useElectronEventaInvoke(dshPetGet)
  const configureNative = useElectronEventaInvoke(dshPetConfigure)
  const selectNative = useElectronEventaInvoke(dshPetSelectClass)
  const state = shallowRef<DshPetLibraryState>({ selectedId: 'wow-class-warrior', scale: 1, packs: [] })
  const busy = ref(false)
  const failed = ref(false)
  const initialized = ref(false)
  let loading: Promise<void> | undefined
  const pack = computed(() => state.value.packs.find(pack => pack.id === state.value.selectedId))
  const scale = computed(() => state.value.scale)
  const stop = context.value.on(dshPetChanged, ({ body }) => {
    try {
      applyState(body)
    }
    catch {
      failed.value = true
    }
  })
  onScopeDispose(stop)

  function applyState(input: unknown) {
    const next = parse(dshPetLibraryStateSchema, input)
    const previous = state.value
    if (JSON.stringify(next) === JSON.stringify(previous))
      return
    // Unchanged packs keep their identity so scale edits and native refreshes do not restart playback.
    next.packs = next.packs.map((pack) => {
      const existing = previous.packs.find(entry => entry.id === pack.id)
      return existing && JSON.stringify(existing) === JSON.stringify(pack) ? existing : pack
    })
    state.value = next
  }

  async function refresh() {
    failed.value = false
    try {
      applyState(await get())
      initialized.value = true
    }
    catch {
      failed.value = true
    }
  }

  function initialize() {
    if (initialized.value)
      return Promise.resolve()
    loading ??= refresh().finally(() => loading = undefined)
    return loading
  }

  async function update(operation: () => Promise<DshPetLibraryState | null>) {
    if (busy.value)
      return false
    busy.value = true
    failed.value = false
    try {
      const next = await operation()
      if (!next)
        return false
      applyState(next)
      initialized.value = true
      return true
    }
    catch {
      failed.value = true
      return false
    }
    finally {
      busy.value = false
    }
  }

  function configure(input: DshPetConfigure) {
    return update(() => configureNative(input))
  }

  function selectClass(input: DshPetClassSelection) {
    return update(() => selectNative(input))
  }

  return { state, pack, scale, busy, failed, initialized, initialize, refresh, configure, selectClass }
})
