import { freeze } from 'immer'
import { cupHandsBusy } from '../hands'
import { initialState } from '../initial-state'
import { carriedBatch } from '../inventory/batches'
import { cupCount } from '../inventory/cups'
import type { Action, PlayerApi, PlayerResult, PlayerView, WorkFocus } from '../player-api'
import { craftWorkStation } from '../production/drink/rules'
import { preparationStation } from '../production/preparation/rules'
import type { GameRuntime } from '../runtime'
import type { GameState } from '../state'
import { createPlayerProjection } from './project-player'
import { actionSound, tickSound } from './sound-cues'
import { confirmationAt, interactionAt, toolAt, workActionAt } from './station-interactions'

export function createPlayerApi(
  runtime: GameRuntime,
  onSound: (sound: ReturnType<typeof actionSound>) => void,
): PlayerApi {
  const projectPlayer = createPlayerProjection()
  let previous: PlayerView | null = null
  let source: GameState | null = null
  let key = ''

  return {
    read(query) {
      const nextKey = `${query.target}:${query.panel}:${query.detailed}:${query.focus?.kind}:${query.focus?.id}`
      if (source === runtime.getSnapshot() && nextKey === key && previous) return previous
      const next = projectPlayer(
        runtime.getSnapshot(),
        query.target,
        query.panel,
        runtime.getActiveInput(),
        query.detailed,
        query.focus,
      )
      previous = freeze(shareView(previous, next), true)
      source = runtime.getSnapshot()
      key = nextKey
      return previous
    },
    subscribe: runtime.subscribe,
    execute(command) {
      const before = runtime.getSnapshot()
      const result = runtime.dispatch(command)
      const after = runtime.getSnapshot()
      if (!result?.failed) onSound(actionSound(command, before, after))

      return {
        events: result?.events ?? [],
        failed: result?.failed ?? false,
        navigation: navigationAfter(command, before, after, !!result?.failed),
        focus: result?.failed ? undefined : focusAfter(command, after),
      }
    },
    advance(seconds) {
      const before = runtime.getSnapshot()
      runtime.tick(seconds)
      const events = runtime.getEvents()
      if (!events.some((event) => event.tone === 'error')) onSound(tickSound(before, runtime.getSnapshot()))
      return events
    },
    stop: () => {
      runtime.stopActiveInput()
      source = null
    },
    isUsing: () => !!runtime.getActiveInput(),
    activeStation: () => runtime.getActiveInput()?.station ?? null,
    interaction: (station) => interactionAt(runtime.getSnapshot(), station),
    use: (station) => workActionAt(runtime.getSnapshot(), station),
    tool: (station) => toolAt(runtime.getSnapshot(), station),
    confirm: (station) => confirmationAt(runtime.getSnapshot(), station),
    reset: () => runtime.replace(initialState()),
  }
}

function navigationAfter(
  action: Action,
  before: GameState,
  state: GameState,
  failed: boolean,
): PlayerResult['navigation'] {
  if (failed) return 'keep'
  if (action.type === 'next-day') return 'new-day'
  if (state.phase === 'summary') return 'summary'
  if ((action.type === 'wash' || action.type === 'take-washed') && state.washing)
    return state.washing.stage === 'carrying' ? 'carry' : 'work'
  if (
    (action.type === 'take-cup' && state.cup) ||
    (action.type === 'take-supply' && state.supplyDelivery) ||
    (action.type === 'take-cups' && state.cupDelivery) ||
    (action.type === 'ice-take' && state.ice.bucketHeld) ||
    ((action.type === 'take-batch' || action.type === 'buy') && carriedBatch(state))
  )
    return 'carry'
  if ((action.type === 'food-pick' && state.foodWork) || (action.type === 'food-move' && action.location === 'hand'))
    return 'carry'
  if ((action.type === 'start-cold-brew' || action.type === 'collect-cold-brew') && state.coldBrew) return 'work'
  if (action.type === 'start-preparation' && state.preparation && preparationStation(state.preparation) === 'prep')
    return 'work'
  if (action.type === 'cold-tool' && before.coldBrew?.stage === 'ground' && state.coldBrew?.tool) return 'carry'
  if (
    action.type === 'drip-tool' &&
    state.drip[action.temperature]?.stage === 'ground' &&
    state.drip[action.temperature]?.tool
  )
    return 'carry'
  if (action.type === 'start-cleaning' && !before.cleaning && state.cleaning) return 'work'
  if ((action.type === 'collect-cup' && cupCount(state.cleaning?.heldCups)) || action.type === 'drop-used-cups')
    return 'carry'
  if ((action.type === 'pick-cup' || action.type === 'pick-vessel') && cupHandsBusy(state.cup)) return 'carry'
  if (
    (action.type === 'place-cup' || action.type === 'place-vessel') &&
    !cupHandsBusy(state.cup) &&
    craftWorkStation(state) === action.station
  )
    return 'work'
  if (action.type === 'return-batch' && !carriedBatch(state))
    return action.station === 'prep' || action.station === 'cold-prep' ? 'work' : 'carry'
  return 'keep'
}

/** Reuse unchanged public objects; never expose internal game-state objects. */
export function shareView<T>(before: T | null, next: T): T {
  if (Object.is(before, next)) return next
  if (!before || !next || typeof before !== 'object' || typeof next !== 'object') return next

  if (Array.isArray(next)) {
    if (!Array.isArray(before) || before.length !== next.length) return next
    const items = next.map((value, index) => shareView(before[index], value))
    return items.every((value, index) => Object.is(value, before[index])) ? before : (items as T)
  }

  const previous = before as Record<string, unknown>,
    value = next as Record<string, unknown>
  const entries = Object.entries(value)
  if (Object.keys(previous).length !== entries.length) return next
  const result = Object.fromEntries(entries.map(([key, value]) => [key, shareView(previous[key], value)]))
  return entries.every(([key]) => Object.is(previous[key], result[key])) ? before : (result as T)
}

function focusAfter(action: Action, state: GameState): WorkFocus | undefined {
  if ((action.type.startsWith('prep-') || action.type === 'start-preparation') && state.preparation)
    return { kind: 'preparation', id: state.preparation.id }
  if ((action.type.startsWith('cold-') || action.type === 'start-cold-brew') && state.coldBrew)
    return { kind: 'cold', id: state.coldBrew.id }
  if (action.type.startsWith('drip-') && 'temperature' in action && state.drip[action.temperature])
    return { kind: 'drip', id: state.drip[action.temperature]!.id }
  if ((action.type.startsWith('wash') || action.type === 'take-washed') && state.washing)
    return { kind: 'washing', id: state.washing.id }
  if ((action.type.startsWith('clean-') || action.type === 'start-cleaning') && state.cleaning)
    return { kind: 'cleaning', id: state.cleaning.id }
  if (action.type.startsWith('food-') && state.foodWork) return { kind: 'food', id: state.foodWork.lineId }
  if (
    [
      'take-cup',
      'pick-cup',
      'place-cup',
      'pick-vessel',
      'place-vessel',
      'attach-sticker',
      'choose',
      'tool',
      'use-start',
      'confirm-craft',
    ].includes(action.type) &&
    state.cup
  )
    return { kind: 'drink', id: state.cup.id }
  return undefined
}
