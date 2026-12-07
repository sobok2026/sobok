import type { Action } from '../../commands'
import { type Feedback, feedback } from '../../events'
import { say, startJob } from '../../feedback'
import { craftingHandsBusy, cupHandsBusy } from '../../hands'
import { addAmounts, newBatch } from '../../inventory/inventory'
import type { WorkContext } from '../../work-context'
import { GRINDER_HOPPER_POUNDS } from '../grinder/rules'
import {
  COLD_BREW_BEANS,
  COLD_BREW_COST,
  COLD_BREW_HOURS,
  COLD_BREW_OUTPUT,
  coldBrewStep,
  createColdBrew,
  judgeColdBrew,
} from './rules'

export function handleColdBrewActions(
  work: WorkContext,
  action: Extract<
    Action,
    {
      type:
        | 'start-cold-brew'
        | 'cold-grind'
        | 'cold-tool'
        | 'cold-use'
        | 'cold-confirm'
        | 'collect-cold-brew'
        | 'discard-cold-brew'
    }
  >,
) {
  const s = work.state
  const fail = (text: Feedback) => say(s, text, 'error')

  switch (action.type) {
    case 'start-cold-brew':
      if (s.coldBrew) {
        fail(feedback('cold-brew.start-cold-brew.1'))
        break
      }

      if (craftingHandsBusy(s)) {
        fail(feedback('cold-brew.start-cold-brew.2'))
        break
      }

      if (s.cash < COLD_BREW_COST) {
        fail(feedback('cold-brew.start-cold-brew.3'))
        break
      }

      s.cash -= COLD_BREW_COST
      s.totals.coldBrewPurchases += COLD_BREW_COST
      s.coldBrew = createColdBrew()
      say(s, feedback('cold-brew.start-cold-brew.4'))
      break
    case 'cold-grind': {
      const brew = s.coldBrew
      if (brew?.stage !== 'grind' || brew.fault) break
      if (craftingHandsBusy(s)) {
        fail(feedback('cold-brew.cold-grind.1'))
        break
      }
      if (s.grindSetting !== 'coarse') {
        fail(feedback('cold-brew.cold-grind.2'))
        break
      }

      brew.groundBeans = Math.min(COLD_BREW_BEANS, brew.groundBeans + GRINDER_HOPPER_POUNDS)
      if (brew.groundBeans === COLD_BREW_BEANS) brew.stage = 'ground'
      say(
        s,
        brew.stage === 'ground' ? feedback('cold-brew.cold-grind.3') : feedback('cold-brew.cold-grind.4'),
        'success',
      )
      break
    }
    case 'cold-tool': {
      const brew = s.coldBrew
      if (brew?.stage === 'ground' && !brew.fault && !craftingHandsBusy(s)) {
        brew.stage = 'measuring'
        brew.tool = 'bean-bag'
        say(s, feedback('cold-brew.cold-tool.1'))
        break
      }
      if (brew?.stage !== 'measuring') {
        break
      }

      if (brew.tool) {
        brew.tool = null
      } else if (!brew.fault && !cupHandsBusy(s.cup) && !s.preparation?.tool) {
        brew.tool = coldBrewStep(brew).tool
      } else {
        fail(feedback('cold-brew.cold-tool.2'))
        break
      }

      say(s, brew.tool ? feedback('cold-brew.cold-tool.3') : feedback('cold-brew.cold-tool.4'))
      break
    }
    case 'cold-use': {
      const brew = s.coldBrew
      if (brew?.stage !== 'measuring' || brew.fault) {
        break
      }

      if (craftingHandsBusy(s)) {
        fail(feedback('cold-brew.cold-grind.1'))
        break
      }

      const step = coldBrewStep(brew)

      if (brew.tool !== step.tool) {
        fail(feedback('cold-brew.cold-use.1'))
        break
      }

      if (brew.step === 2) {
        brew.stage = 'extracting'
        startJob(s, 'cold-brew', 'cold-prep', '콜드 브루 추출', COLD_BREW_HOURS * 3600, { preparationId: brew.id })
      } else {
        work.input = { kind: 'cold', preparationId: brew.id, step: brew.step, station: 'cold-prep' }
      }

      break
    }
    case 'cold-confirm': {
      const brew = s.coldBrew
      if (brew?.stage !== 'measuring' || brew.fault || brew.step === 2) {
        break
      }

      if (brew.tool) {
        fail(feedback('cold-brew.cold-confirm.1'))
        break
      }

      const judgement = judgeColdBrew(brew)
      if (judgement === 'under') {
        fail(brew.step === 0 ? feedback('cold-brew.cold-confirm.2') : feedback('cold-brew.cold-confirm.3'))
        break
      }
      if (judgement === 'over') {
        brew.fault = feedback('cold-brew.cold-confirm.4')
        fail(brew.fault)
        break
      }

      brew.step++
      brew.progress = 0
      say(s, feedback('cold-brew.cold-confirm.5'), 'success')
      break
    }
    case 'collect-cold-brew': {
      const brew = s.coldBrew
      if (brew?.stage !== 'finished' || brew.completedAt === null) {
        break
      }

      if (craftingHandsBusy(s)) {
        fail(feedback('cold-brew.start-cold-brew.2'))
        break
      }

      const batch = newBatch('cold-brew', COLD_BREW_OUTPUT, brew.completedAt, 'cold-prep')
      s.batches.push(batch)
      brew.batchId = batch.id
      brew.stage = 'ready'
      say(s, feedback('cold-brew.collect-cold-brew.1'), 'success')
      break
    }
    case 'discard-cold-brew': {
      const brew = s.coldBrew
      if (!brew) {
        break
      }

      if (brew.batchId) {
        const batch = s.batches.find((item) => item.id === brew.batchId)
        if (batch) {
          addAmounts(s.totals.disposed, { 'cold-brew': batch.amount })
          batch.amount = 0
        }
      } else if (brew.stage === 'finished') {
        addAmounts(s.totals.disposed, { 'cold-brew': COLD_BREW_OUTPUT })
      } else {
        s.totals.coldBrewDiscardedBeans += COLD_BREW_BEANS
      }

      s.jobs = s.jobs.filter((job) => job.preparationId !== brew.id)
      s.coldBrew = null
      s.trash++
      say(s, feedback('cold-brew.discard-cold-brew.1'))
      break
    }
  }
}

export function applyColdBrew(work: WorkContext, seconds: number) {
  const s = work.state
  const brew = s.coldBrew

  if (brew?.stage !== 'measuring' || brew.fault || brew.step === 2) {
    work.input = null
    return
  }

  const step = coldBrewStep(brew)
  const delta = Math.min(seconds * step.rate, Math.max(0, step.cap - brew.progress))
  brew.progress += delta

  if (brew.step === 0) {
    brew.beans += delta
  } else {
    brew.water += delta
  }
  if (brew.progress >= step.cap) {
    work.input = null
  }
}
