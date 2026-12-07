import { josa } from '../../../shared/format'
import type { Action } from '../../commands'
import { type Feedback, feedback } from '../../events'
import { say } from '../../feedback'
import { cupHandsBusy } from '../../hands'
import { addAmounts, newBatch } from '../../inventory/inventory'
import type { Preparation } from '../../state'
import type { WorkContext } from '../../work-context'
import { decideObservation, skipObservedSteps } from '../conditions'
import {
  applyProduction,
  beginProduction,
  chooseSetting,
  confirmProduction,
  releaseProductionTool,
  workIsBusy,
} from '../runtime'
import type { WorkStep } from '../workflow'
import { createPreparation, PREPARATIONS, preparationStation, preparationStep } from './rules'

const ownerFor = (prep: Preparation) => ({
  kind: 'preparation' as const,
  id: prep.id,
  station: preparationStation(prep),
})

function reserveTool(work: WorkContext, prep: Preparation, step: WorkStep) {
  if (!step.requiresReusableTool || prep.reservedTool) {
    return true
  }

  if (!work.state.tools.clean) {
    say(work.state, feedback('preparation.reserve-tool.1'), 'error')
    return false
  }

  work.state.tools.clean--
  prep.reservedTool = true
  return true
}

export function handlePreparationActions(
  work: WorkContext,
  action: Extract<
    Action,
    { type: 'start-preparation' | 'prep-tool' | 'prep-use' | 'prep-confirm' | 'prep-choose' | 'discard-preparation' }
  >,
) {
  const s = work.state
  const fail = (text: Feedback) => say(s, text, 'error')

  switch (action.type) {
    case 'start-preparation': {
      const definition = PREPARATIONS[action.recipe]

      if (!definition) {
        fail(feedback('preparation.start-preparation.1'))
        break
      }

      if (s.preparation || s.cup?.craft.location === 'prep' || s.jobs.some((job) => job.station === 'prep')) {
        fail(feedback('preparation.start-preparation.2'))
        break
      }

      if (cupHandsBusy(s.cup)) {
        fail(feedback('preparation.start-preparation.3'))
        break
      }

      s.preparation = createPreparation(action.recipe)
      say(s, feedback('preparation.start-preparation.4', String(definition.name)))
      break
    }
    case 'prep-tool': {
      const prep = s.preparation
      if (!prep || prep.stage === 'ready') {
        break
      }

      if (prep.tool) {
        prep.tool = null
        if (work.input?.kind === 'prep' && work.input.preparationId === prep.id) {
          work.input = null
        }
        say(s, feedback('preparation.prep-tool.1'))
        break
      }

      if (prep.fault) {
        fail(prep.fault)
        break
      }

      if (expirePreparation(work, s.time)) {
        break
      }

      if (cupHandsBusy(s.cup)) {
        fail(feedback('preparation.start-preparation.3'))
        break
      }

      if (prep.stage !== 'measuring' || workIsBusy(work, ownerFor(prep))) {
        break
      }
      const step = preparationStep(prep)

      if (step?.tool && reserveTool(work, prep, step)) {
        prep.tool = step.tool.id
        say(s, feedback('drink.handle-craft-actions.5', String(josa(step.tool.name, '을', '를'))))
      }

      break
    }
    case 'prep-use': {
      const prep = s.preparation
      if (prep?.stage !== 'measuring' || prep.fault || expirePreparation(work, s.time)) {
        break
      }

      if (cupHandsBusy(s.cup)) {
        fail(feedback('preparation.start-preparation.3'))
        break
      }

      const step = preparationStep(prep)
      if (!step || !reserveTool(work, prep, step)) {
        break
      }
      if (beginProduction(work, prep, step, ownerFor(prep))) {
        prep.stage = 'processing'
        skipObservedSteps(PREPARATIONS[prep.recipe].steps, prep)
      }
      break
    }
    case 'prep-choose': {
      const prep = s.preparation
      const step = prep?.stage === 'measuring' && !prep.fault ? preparationStep(prep) : undefined
      if (prep && step) {
        chooseSetting(prep, step, action.key, action.value)
      }
      break
    }
    case 'prep-confirm': {
      const prep = s.preparation
      if (prep?.stage !== 'measuring' || prep.fault || expirePreparation(work, s.time)) {
        break
      }
      if (workIsBusy(work, ownerFor(prep))) {
        break
      }

      if (cupHandsBusy(s.cup)) {
        fail(feedback('preparation.start-preparation.3'))
        break
      }

      const step = preparationStep(prep)
      const steps = PREPARATIONS[prep.recipe].steps

      if (step?.kind === 'condition') {
        if (!action.observation || !decideObservation(steps, prep, action.observation.id, action.observation.value)) {
          fail(feedback('drink.handle-craft-actions.20'))
          break
        }

        if (work.input?.kind === 'prep' && work.input.preparationId === prep.id) {
          work.input = null
        }
        if (prep.cursor === steps.length) {
          finishPreparation(work, s.time)
        } else {
          say(s, feedback('drink.handle-craft-actions.21'), 'success')
        }
        break
      }

      if (action.observation) {
        break
      }
      if (!step || !confirmProduction(work, prep, step, ownerFor(prep))) {
        break
      }
      skipObservedSteps(steps, prep)
      if (prep.cursor === PREPARATIONS[prep.recipe].steps.length) {
        finishPreparation(work, s.time)
      } else {
        say(s, feedback('preparation.prep-confirm.1'), 'success')
      }
      break
    }
    case 'discard-preparation': {
      const prep = s.preparation
      if (!prep) {
        break
      }
      releaseProductionTool(work, prep)

      if (prep.batchId) {
        const batch = s.batches.find((item) => item.id === prep.batchId)
        if (batch) {
          addAmounts(s.totals.disposed, { [batch.ingredient]: batch.amount })
          batch.amount = 0
        }
      } else {
        addAmounts(s.totals.disposed, prep.consumed)
      }

      s.jobs = s.jobs.filter((job) => job.preparationId !== prep.id)
      if (work.input?.kind === 'prep' && work.input.preparationId === prep.id) {
        work.input = null
      }
      s.preparation = null
      s.trash++
      say(s, feedback('preparation.discard-preparation.1'))
      break
    }
  }
}

export function expirePreparation(work: WorkContext, at: number) {
  const prep = work.state.preparation
  if (
    !prep ||
    prep.fault ||
    prep.stage === 'ready' ||
    prep.ingredientExpiresAt === null ||
    prep.ingredientExpiresAt > at
  ) {
    return false
  }
  prep.fault = feedback('preparation.expire-preparation.1')
  prep.tool = null
  prep.stage = 'measuring'
  work.state.jobs = work.state.jobs.filter((job) => job.preparationId !== prep.id)
  if (work.input?.kind === 'prep' && work.input.preparationId === prep.id) {
    work.input = null
  }
  say(work.state, prep.fault, 'error')
  return true
}

export function finishPreparation(work: WorkContext, completedAt: number) {
  const s = work.state
  const prep = s.preparation
  if (!prep || prep.stage === 'ready' || prep.fault || expirePreparation(work, completedAt)) {
    return
  }
  const definition = PREPARATIONS[prep.recipe]
  if (prep.cursor !== definition.steps.length || workIsBusy(work, ownerFor(prep))) {
    return
  }
  const batch = newBatch(definition.output.materialId, definition.output.amount, completedAt, preparationStation(prep))
  batch.ingredientExpiresAt = prep.ingredientExpiresAt
  if (prep.ingredientExpiresAt !== null) {
    batch.expiresAt = Math.min(batch.expiresAt ?? prep.ingredientExpiresAt, prep.ingredientExpiresAt)
  }
  s.batches.push(batch)
  prep.stage = 'ready'
  prep.batchId = batch.id
  prep.tool = null
  releaseProductionTool(work, prep)
  s.totals.prepared++
  const expired = batch.expiresAt !== null && batch.expiresAt <= s.time
  say(
    s,
    expired
      ? feedback('preparation.finish-preparation.1', String(definition.name))
      : feedback('preparation.finish-preparation.2', String(definition.name)),
    expired ? 'error' : 'success',
  )
}

export function applyPreparation(work: WorkContext, step: WorkStep, delta: number) {
  const prep = work.state.preparation

  if (
    prep?.stage !== 'measuring' ||
    prep.fault ||
    expirePreparation(work, work.state.time) ||
    preparationStep(prep)?.id !== step.id ||
    prep.tool !== (step.tool?.id ?? null) ||
    cupHandsBusy(work.state.cup)
  ) {
    work.input = null
    return
  }

  applyProduction(work, prep, step, delta)
}
