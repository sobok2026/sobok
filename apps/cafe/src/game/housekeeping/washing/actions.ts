import { uid } from '../../../shared/id'
import type { Action } from '../../commands'
import { type Feedback, feedback } from '../../events'
import { say } from '../../feedback'
import { craftingHandsBusy } from '../../hands'
import type { WorkContext } from '../../work-context'
import { WASH_NAMES, WASH_STEPS, washDestination, washStock } from './rules'

export function handleWashingActions(
  work: WorkContext,
  action: Extract<
    Action,
    { type: 'wash' | 'wash-tool' | 'wash-use' | 'wash-confirm' | 'take-washed' | 'leave-wash' | 'store-washed' }
  >,
) {
  const s = work.state
  const fail = (text: Feedback) => say(s, text, 'error')

  switch (action.type) {
    case 'wash':
      if (s.washing) {
        fail(feedback('washing.wash.1'))
        break
      }

      if (craftingHandsBusy(s)) {
        fail(feedback('washing.wash.2'))
        break
      }

      if (!washStock(s, action.item).dirty) {
        fail(feedback('washing.wash.3'))
        break
      }

      washStock(s, action.item).dirty--
      s.washing = { id: uid(), item: action.item, stage: 'scrub', progress: 0, spongeHeld: false }
      say(s, feedback('washing.wash.4', String(WASH_NAMES[action.item])))
      break
    case 'wash-tool':
      if (s.washing?.stage !== 'scrub') {
        break
      }

      if (craftingHandsBusy(s)) {
        fail(feedback('washing.wash-tool.1'))
        break
      }

      s.washing.spongeHeld = !s.washing.spongeHeld
      say(s, s.washing.spongeHeld ? feedback('washing.wash-tool.2') : feedback('washing.wash-tool.3'))
      break
    case 'wash-use': {
      const washing = s.washing
      if (!washing || !['scrub', 'rinse'].includes(washing.stage)) {
        break
      }

      if (craftingHandsBusy(s)) {
        fail(feedback('washing.wash-tool.1'))
        break
      }

      if (washing.stage === 'scrub' && !washing.spongeHeld) {
        fail(feedback('washing.wash-use.1'))
        break
      }

      work.input = { kind: 'wash', washingId: washing.id, stage: washing.stage as 'scrub' | 'rinse', station: 'wash' }
      break
    }
    case 'wash-confirm': {
      const washing = s.washing
      if (!washing || (washing.stage !== 'scrub' && washing.stage !== 'rinse')) {
        break
      }

      if (craftingHandsBusy(s)) {
        fail(feedback('washing.wash-tool.1'))
        break
      }

      if (washing.spongeHeld) {
        fail(feedback('washing.wash-confirm.1'))
        break
      }

      if (washing.progress < WASH_STEPS[washing.stage].seconds) {
        fail(feedback('washing.wash-confirm.2'))
        break
      }

      if (washing.stage === 'scrub') {
        washing.stage = 'rinse'
        washing.progress = 0
        say(s, feedback('washing.wash-confirm.3'), 'success')
      } else {
        washing.stage = 'ready'
        washing.progress = 0
        washStock(s, washing.item).washed++
        s.totals.washed++
        say(s, feedback('washing.wash-confirm.4', String(WASH_NAMES[washing.item])), 'success')
      }

      break
    }
    case 'take-washed':
      if (s.washing && s.washing.stage !== 'ready') {
        fail(feedback('washing.take-washed.1'))
        break
      }

      if (craftingHandsBusy(s)) {
        fail(feedback('washing.take-washed.2'))
        break
      }

      if (s.washing && s.washing.item !== action.item) {
        fail(feedback('washing.take-washed.3'))
        break
      }

      if (!washStock(s, action.item).washed) {
        fail(feedback('washing.take-washed.4'))
        break
      }

      washStock(s, action.item).washed--
      s.washing = { id: uid(), item: action.item, stage: 'carrying', progress: 0, spongeHeld: false }
      say(s, feedback('washing.take-washed.5', String(WASH_NAMES[action.item])))
      break
    case 'leave-wash':
      if (!s.washing) {
        break
      }
      if (s.washing.stage === 'carrying') {
        washStock(s, s.washing.item).washed++
      } else if (s.washing.stage !== 'ready') {
        washStock(s, s.washing.item).dirty++
      }
      s.washing = null
      say(s, feedback('washing.leave-wash.1'))
      break
    case 'store-washed':
      if (s.washing?.stage !== 'carrying' || action.station !== washDestination(s.washing.item)) {
        fail(feedback('washing.store-washed.1'))
        break
      }

      washStock(s, s.washing.item).clean++
      s.washing = null
      say(s, feedback('washing.store-washed.2'), 'success')
      break
  }
}
