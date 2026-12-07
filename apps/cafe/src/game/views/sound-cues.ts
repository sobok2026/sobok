import { recipeFor } from '../../content/recipes'
import { STATIONS } from '../../content/stations'
import type { Action } from '../commands'
import { cupService } from '../inventory/cups'
import { operationFor } from '../production/drink/rules'
import { preparationStep } from '../production/preparation/rules'
import type { GameState } from '../state'
import type { ActiveInput } from '../work-context'

type WorkSound = 'ice' | 'complete' | 'serve'
type WorkLoop = 'pour-cup' | 'pour-milk' | 'espresso' | 'steam' | 'wipe-table'

function completedWork(previous: GameState, current: GameState) {
  return (
    current.totals.prepared > previous.totals.prepared ||
    current.totals.washed > previous.totals.washed ||
    current.totals.cleaned > previous.totals.cleaned
  )
}

export function actionSound(action: Action, previous: GameState, current: GameState): WorkSound | null {
  if ((action.type === 'ice-take' || action.type === 'ice-fill') && current.ice.bucket !== previous.ice.bucket)
    return 'ice'
  if (current.totals.served > previous.totals.served) {
    return 'serve'
  }
  if (completedWork(previous, current)) {
    return 'complete'
  }
  if (
    action.type === 'confirm-craft' &&
    current.cup &&
    previous.cup?.id === current.cup.id &&
    current.cup.craft.cursor > previous.cup.craft.cursor &&
    current.cup.craft.cursor ===
      recipeFor(
        current.cup.recipe,
        current.cup.craft.size,
        cupService(current.cup.craft.kind),
        current.cup.craft.customizations,
      ).steps.length
  ) {
    return 'complete'
  }

  if (action.type === 'use-start' && previous.cup && current.cup) {
    const op = operationFor(previous.cup.recipe, previous.cup.craft)
    if (current.cup.craft.progress > previous.cup.craft.progress) {
      return op?.operation.action === 'add' && op.operation.materialId === 'ice' ? 'ice' : null
    }
  }

  return null
}

export function tickSound(previous: GameState, current: GameState): WorkSound | null {
  if (
    completedWork(previous, current) ||
    previous.jobs.some((job) => job.endsAt <= current.time && !current.jobs.some((item) => item.id === job.id))
  ) {
    return 'complete'
  }
  return null
}

export function workLoop(state: GameState, input: ActiveInput, position: GameState['position']): WorkLoop | null {
  if (input?.kind === 'clean') {
    return state.cleaning?.stage === 'wipe' ? 'wipe-table' : null
  }
  if (input?.kind === 'cold') {
    return state.coldBrew?.step === 1 ? 'pour-cup' : null
  }

  if (input?.kind === 'prep' && state.preparation) {
    const step = preparationStep(state.preparation)
    if (step?.kind === 'pour') {
      return step.operation.action === 'add' && ['milk', 'cream'].includes(step.operation.materialId)
        ? 'pour-milk'
        : 'pour-cup'
    }
  }

  if (input?.kind === 'drink' && state.cup) {
    const op = operationFor(state.cup.recipe, state.cup.craft)
    if (op?.kind === 'pour') {
      return op.operation.action === 'add' && ['milk', 'cream'].includes(op.operation.materialId)
        ? 'pour-milk'
        : 'pour-cup'
    }
  }

  const machine = state.jobs
    .filter(
      (job) =>
        job.kind === 'production' &&
        ['steam-wand', 'espresso-machine'].includes(job.equipmentId ?? '') &&
        job.endsAt > state.time,
    )
    .map((job) => ({
      job,
      distance: Math.hypot(position[0] - STATIONS[job.station].x, position[1] - STATIONS[job.station].z, position[4]),
    }))
    .filter((item) => item.distance <= 3.5)
    .sort((a, b) => a.distance - b.distance)[0]
  if (!machine) {
    return null
  }
  return machine.job.equipmentId === 'steam-wand' ? 'steam' : 'espresso'
}
