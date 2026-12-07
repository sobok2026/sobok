import { ingredientLifetime } from '../../../content/ingredients'
import { expiryAt } from '../../../content/lifetime'
import { uid } from '../../../shared/id'
import type { DripAction } from '../../commands'
import { type Feedback, feedback } from '../../events'
import { say, startJob } from '../../feedback'
import { craftingHandsBusy } from '../../hands'
import { carriedBatch } from '../../inventory/batches'
import { addAmounts, consume, newBatch } from '../../inventory/inventory'
import { MEASURE_TOLERANCE } from '../../production/runtime'
import type { DripBrew, Job } from '../../state'
import type { GameDraft, WorkContext } from '../../work-context'
import {
  DRIP,
  DRIP_BEANS,
  type DripTemperature,
  dripBeanIngredient,
  dripBeanSchema,
  dripDose,
  dripHandsBusy,
  dripIngredient,
  dripTemperatures,
} from './rules'

function outputBatch(state: GameDraft, temperature: DripTemperature, brew: DripBrew) {
  const batch = newBatch(dripIngredient(temperature), DRIP.waterMilliliters + brew.ice, brew.completedAt!, 'urn')
  batch.dripBean = brew.bean
  batch.ingredientExpiresAt = brew.ingredientExpiresAt
  batch.labelled = temperature === 'hot'
  batch.expiresAt = Math.min(batch.expiresAt!, brew.ingredientExpiresAt ?? Infinity)
  state.batches.push(batch)
  brew.stage = 'ready'
  brew.batchId = batch.id
}

export function finishDripJob(state: GameDraft, job: Job) {
  const temperature = dripTemperatures.find((temperature) => state.drip[temperature]?.id === job.preparationId)
  if (!temperature) return
  const brew = state.drip[temperature]!
  if (brew.stage !== 'extracting' || brew.fault) return

  if (brew.ingredientExpiresAt !== null && brew.ingredientExpiresAt <= job.endsAt) {
    brew.fault = feedback('drip-coffee.finish-drip-job.1')
    say(state, brew.fault, 'error')
    return
  }

  brew.completedAt = job.endsAt
  state.totals.prepared++
  state.trash++

  if (temperature === 'hot') {
    outputBatch(state, temperature, brew)
    say(state, feedback('drip-coffee.finish-drip-job.2', String(DRIP_BEANS[brew.bean])), 'success', 'completion')
  } else {
    brew.stage = 'ice'
    say(state, feedback('drip-coffee.finish-drip-job.3', String(DRIP_BEANS[brew.bean])), 'success', 'completion')
  }
}

export function settleDrip(state: GameDraft) {
  for (const temperature of dripTemperatures) {
    const brew = state.drip[temperature]
    if (!brew) continue

    if (brew.stage === 'ready') {
      const batch = state.batches.find((batch) => batch.id === brew.batchId)
      if (batch && batch.amount <= 1e-9) state.batches = state.batches.filter((item) => item.id !== batch.id)
      if (!batch || batch.amount <= 1e-9 || !['urn', 'hand'].includes(batch.location)) state.drip[temperature] = null
      continue
    }

    const expiresAt =
      brew.completedAt === null
        ? brew.ingredientExpiresAt
        : Math.min(
            expiryAt(brew.completedAt, ingredientLifetime(dripIngredient(temperature), 'room')),
            brew.ingredientExpiresAt ?? Infinity,
          )
    if (!brew.fault && expiresAt !== null && expiresAt <= state.time) {
      brew.fault = feedback('drip-coffee.settle-drip.1')
      brew.tool = false
      state.jobs = state.jobs.filter((job) => job.preparationId !== brew.id)
      say(state, brew.fault, 'error')
    }
  }
}

export function handleDripActions(work: WorkContext, action: DripAction) {
  const s = work.state
  const fail = (message: Feedback) => say(s, message, 'error')
  if (action.type === 'drip-stop') return

  if (action.type === 'set-cow') {
    if (!dripBeanSchema.safeParse(action.hot).success || !dripBeanSchema.safeParse(action.iced).success) return
    s.cow = { hot: action.hot, iced: action.iced }
    say(s, feedback('drip-coffee.handle-drip-actions.1'), 'success')
    return
  }

  const temperature = action.temperature
  const brew = s.drip[temperature]
  if (action.type === 'drip-prepare') {
    if (brew) return fail(feedback('drip-coffee.handle-drip-actions.2'))
    if (!dripBeanSchema.safeParse(action.bean).success) return
    if (craftingHandsBusy(s) || dripHandsBusy(s) || carriedBatch(s))
      return fail(feedback('cold-brew.start-cold-brew.2'))

    s.drip[temperature] = {
      id: uid(),
      bean: action.bean,
      stage: 'filter',
      beans: 0,
      ice: 0,
      tool: false,
      ingredientExpiresAt: null,
      completedAt: null,
      batchId: null,
      fault: null,
    }
    say(
      s,
      feedback('drip-coffee.handle-drip-actions.3', String(DRIP_BEANS[action.bean]), String(temperature.toUpperCase())),
    )
    return
  }
  if (!brew) return

  if (action.type === 'drip-discard') {
    const batch = s.batches.find((batch) => batch.id === brew.batchId)
    if (batch?.location === 'hand') return fail(feedback('drip-coffee.handle-drip-actions.4'))

    if (batch) {
      addAmounts(s.totals.disposed, { [batch.ingredient]: batch.amount })
      batch.amount = 0
    } else if (brew.completedAt !== null) {
      addAmounts(s.totals.disposed, { [dripIngredient(temperature)]: DRIP.waterMilliliters + brew.ice })
    } else {
      addAmounts(s.totals.disposed, { [dripBeanIngredient(brew.bean)]: brew.beans })
    }

    s.jobs = s.jobs.filter((job) => job.preparationId !== brew.id)
    s.drip[temperature] = null
    s.trash++
    say(s, feedback('drip-coffee.handle-drip-actions.5'))
    return
  }

  if (brew.fault) return fail(brew.fault)
  if (craftingHandsBusy(s) || carriedBatch(s)) return fail(feedback('cold-brew.cold-grind.1'))
  if (dripTemperatures.some((other) => other !== temperature && s.drip[other]?.tool))
    return fail(feedback('drip-coffee.handle-drip-actions.6'))

  if (action.type === 'drip-filter' && brew.stage === 'filter') {
    brew.stage = 'beans'
    say(s, feedback('drip-coffee.handle-drip-actions.7'))
  } else if (action.type === 'drip-tool' && ['beans', 'ice', 'ground'].includes(brew.stage)) {
    brew.tool = !brew.tool
  } else if (action.type === 'drip-use' && brew.tool && (brew.stage === 'beans' || brew.stage === 'ice')) {
    work.input = {
      kind: 'drip',
      station: brew.stage === 'beans' ? 'grinder' : 'urn',
      preparationId: brew.id,
      temperature,
      stage: brew.stage,
    }
  } else if (action.type === 'drip-confirm' && (brew.stage === 'beans' || brew.stage === 'ice')) {
    if (brew.tool) return fail(feedback('cold-brew.cold-confirm.1'))
    const amount = brew.stage === 'beans' ? brew.beans : brew.ice
    const target = brew.stage === 'beans' ? dripDose(temperature) : DRIP.icedIceGrams
    if (amount + 1e-9 < target * (1 - MEASURE_TOLERANCE)) return fail(feedback('drip-coffee.handle-drip-actions.8'))
    if (amount - 1e-9 > target * (1 + MEASURE_TOLERANCE)) {
      brew.fault = feedback('drip-coffee.handle-drip-actions.9')
      return fail(brew.fault)
    }
    brew.stage = brew.stage === 'beans' ? 'grind' : 'mix'
  } else if (action.type === 'drip-grind' && brew.stage === 'grind') {
    if (s.grindSetting !== 'drip') return fail(feedback('drip-coffee.handle-drip-actions.10'))
    brew.stage = 'ground'
    say(s, feedback('drip-coffee.handle-drip-actions.11'), 'success')
  } else if (action.type === 'drip-load' && brew.stage === 'ground') {
    if (!brew.tool) return fail(feedback('drip-coffee.handle-drip-actions.12'))
    brew.tool = false
    brew.stage = 'loaded'
    say(s, feedback('drip-coffee.handle-drip-actions.13'))
  } else if (action.type === 'drip-brew' && brew.stage === 'loaded') {
    brew.stage = 'extracting'
    startJob(s, 'drip-coffee', 'urn', `${temperature.toUpperCase()} 드립 추출`, DRIP.brewSeconds, {
      preparationId: brew.id,
    })
    say(s, feedback('drip-coffee.handle-drip-actions.14'))
  } else if (action.type === 'drip-mix' && brew.stage === 'mix' && temperature === 'iced') {
    outputBatch(s, temperature, brew)
    say(s, feedback('drip-coffee.handle-drip-actions.15'), 'success')
  }
}

export function applyDrip(work: WorkContext, seconds: number) {
  const input = work.input
  if (input?.kind !== 'drip') return
  const brew = work.state.drip[input.temperature]
  if (!brew || brew.id !== input.preparationId || brew.stage !== input.stage || brew.fault || !brew.tool) {
    work.input = null
    return
  }
  const target = brew.stage === 'beans' ? dripDose(input.temperature) : DRIP.icedIceGrams
  const amount = brew.stage === 'beans' ? brew.beans : brew.ice
  const delta = Math.min((seconds * target) / 4, Math.max(0, target * 1.5 - amount))
  if (delta <= 1e-9) {
    work.input = null
    return
  }

  if (brew.stage === 'beans') {
    const used = consume(work.state, { [dripBeanIngredient(brew.bean)]: delta })
    if (!used) {
      work.input = null
      return
    }
    brew.beans += delta
    if (used.earliestExpiry !== null)
      brew.ingredientExpiresAt = Math.min(brew.ingredientExpiresAt ?? Infinity, used.earliestExpiry)
  } else {
    if (!consume(work.state, { ice: delta })) {
      work.input = null
      return
    }
    brew.ice += delta
  }
}
