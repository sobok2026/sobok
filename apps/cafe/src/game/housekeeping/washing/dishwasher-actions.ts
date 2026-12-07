import type { Action } from '../../commands'
import { type Feedback, feedback } from '../../events'
import { say, startJob } from '../../feedback'
import { craftingHandsBusy } from '../../hands'
import type { WorkContext } from '../../work-context'
import {
  DISHWASHER,
  dishwasherJob,
  rackCount,
  rackSlots,
  rackSpace,
  washItems,
  washingHandsBusy,
  washStock,
} from './rules'

export function handleDishwasherActions(
  { state }: WorkContext,
  action: Extract<Action, { type: 'dishwasher-hood' | 'dishwasher-load' | 'dishwasher-unload' }>,
) {
  const machine = state.dishwasher
  const fail = (text: Feedback) => say(state, text, 'error')
  if (dishwasherJob(state) && action.type !== 'dishwasher-hood') {
    fail(feedback('washing.handle-dishwasher-actions.1'))
    return
  }
  if (craftingHandsBusy(state) || washingHandsBusy(state.washing)) {
    fail(feedback('washing.handle-dishwasher-actions.2'))
    return
  }

  switch (action.type) {
    case 'dishwasher-hood':
      machine.hoodOpen = !machine.hoodOpen
      if (machine.hoodOpen) {
        const interrupted = !!dishwasherJob(state)
        state.jobs = state.jobs.filter((job) => job.kind !== 'dishwasher')
        say(state, interrupted ? feedback('washing.dishwasher-hood.1') : feedback('washing.dishwasher-hood.2'))
      } else if (!machine.clean && rackCount(machine.rack)) {
        startJob(state, 'dishwasher', 'dishwasher', '식기 세척', DISHWASHER.cycleSeconds)
      } else {
        say(state, feedback('washing.dishwasher-hood.3'))
      }
      break
    case 'dishwasher-load': {
      if (!machine.hoodOpen || machine.clean) {
        fail(machine.clean ? feedback('washing.dishwasher-load.1') : feedback('washing.dishwasher-load.2'))
        return
      }

      const stock = washStock(state, action.item)
      const count = Math.min(
        stock.dirty,
        Math.floor((DISHWASHER.capacity - rackSpace(machine.rack)) / rackSlots(action.item)),
      )
      if (!count) {
        fail(stock.dirty ? feedback('washing.dishwasher-load.3') : feedback('washing.dishwasher-load.4'))
        return
      }

      stock.dirty -= count
      machine.rack[action.item] = (machine.rack[action.item] ?? 0) + count
      say(state, feedback('washing.dishwasher-load.5', String(count)))
      break
    }
    case 'dishwasher-unload':
      if (!machine.hoodOpen) {
        fail(feedback('washing.dishwasher-load.2'))
        return
      }

      for (const item of washItems) {
        washStock(state, item)[machine.clean ? 'washed' : 'dirty'] += machine.rack[item] ?? 0
      }

      say(state, machine.clean ? feedback('washing.dishwasher-unload.1') : feedback('washing.dishwasher-unload.2'))
      machine.rack = {}
      machine.clean = false
      break
  }
}
