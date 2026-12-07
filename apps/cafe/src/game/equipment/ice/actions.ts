import type { Action } from '../../commands'
import { type Feedback, feedback } from '../../events'
import { say } from '../../feedback'
import { craftingHandsBusy } from '../../hands'
import { washingHandsBusy } from '../../housekeeping/washing/rules'
import type { WorkContext } from '../../work-context'
import { ICE, iceKilograms, settleIce } from './rules'

export function handleIceActions(
  { state }: WorkContext,
  action: Extract<Action, { type: 'ice-toggle' | 'ice-take' | 'ice-fill' | 'ice-return' }>,
) {
  const ice = state.ice
  const fail = (text: Feedback) => say(state, text, 'error')
  if (craftingHandsBusy(state) || washingHandsBusy(state.washing)) {
    fail(feedback('ice.handle-ice-actions.1'))
    return
  }

  switch (action.type) {
    case 'ice-toggle':
      ice.enabled = !ice.enabled
      ice.cycleStartedAt = null
      settleIce(state)
      say(state, ice.enabled ? feedback('ice.ice-toggle.1') : feedback('ice.ice-toggle.2'))
      break
    case 'ice-take': {
      if (ice.bucketHeld) {
        fail(feedback('ice.ice-take.1'))
        return
      }
      if (ice.stored <= 0) {
        fail(ice.enabled ? feedback('ice.ice-take.2') : feedback('ice.ice-take.3'))
        return
      }

      ice.bucket = Math.min(ICE.bucketCapacity, ice.stored)
      ice.bucketHeld = true
      ice.stored -= ice.bucket
      settleIce(state)
      say(state, feedback('ice.ice-take.4', String(iceKilograms(ice.bucket))))
      break
    }
    case 'ice-fill': {
      if (!ice.bucketHeld || ice.bucket <= 0) return
      const amount = Math.min(ice.bucket, ICE.barCapacity - ice.bar)
      if (amount <= 0) {
        fail(feedback('ice.ice-fill.1'))
        return
      }

      ice.bar += amount
      ice.bucket = Math.max(0, ice.bucket - amount)
      say(
        state,
        feedback(
          'ice.ice-fill.2',
          String(iceKilograms(amount)),
          String(ice.bucket ? ' 남은 얼음이 통에 있어요.' : ' 빈 통을 제빙기 옆에 걸어주세요.'),
        ),
        'success',
      )
      break
    }
    case 'ice-return':
      if (!ice.bucketHeld) return
      say(state, ice.bucket > 0 ? feedback('ice.ice-return.1') : feedback('ice.ice-return.2'))
      ice.discarded += ice.bucket
      ice.bucket = 0
      ice.bucketHeld = false
      break
  }
}
