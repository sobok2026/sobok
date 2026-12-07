import { STATIONS } from '../content/stations'
import type { Action } from './commands'
import { dripHandsBusy } from './equipment/drip-coffee/rules'
import { type Feedback, feedback } from './events'
import { say } from './feedback'
import { craftingHandsBusy } from './hands'
import { cleaningHandsBusy } from './housekeeping/cleaning/rules'
import { washingHandsBusy } from './housekeeping/washing/rules'
import { carriedBatch } from './inventory/batches'
import { cupCount } from './inventory/cups'
import type { WorkContext } from './work-context'

export function canDispatch(work: WorkContext, action: Action) {
  const s = work.state
  const fail = (text: Feedback) => say(s, text, 'error')

  if (
    s.ice.bucketHeld &&
    !['ice-fill', 'ice-return', 'close'].includes(action.type) &&
    !action.type.startsWith('pos-')
  ) {
    fail(feedback('game.can-dispatch.1'))
    return false
  }

  if (action.type.startsWith('pos-') || action.type === 'set-cow' || action.type === 'drip-stop') return true

  if (s.foodWork?.location === 'hand' && !action.type.startsWith('food-') && action.type !== 'close') {
    fail(feedback('game.can-dispatch.2'))
    return false
  }

  if (
    dripHandsBusy(s) &&
    !action.type.startsWith('drip-') &&
    !action.type.startsWith('pos-') &&
    action.type !== 'close'
  ) {
    fail(feedback('game.can-dispatch.3'))
    return false
  }

  if (
    s.cupDelivery &&
    ![
      'place-cups',
      'return-cups',
      'pos-add',
      'pos-update',
      'pos-remove',
      'pos-split',
      'pos-clear',
      'pos-pay',
      'pos-void',
      'close',
    ].includes(action.type)
  ) {
    fail(feedback('game.can-dispatch.4'))
    return false
  }

  if (
    carriedBatch(s) &&
    ![
      'return-batch',
      'store-batch',
      'shelve-pack',
      'pos-add',
      'pos-update',
      'pos-remove',
      'pos-split',
      'pos-clear',
      'pos-pay',
      'pos-void',
      'close',
    ].includes(action.type)
  ) {
    fail(carriedBatch(s)!.openedAt === null ? feedback('game.can-dispatch.5') : feedback('game.can-dispatch.6'))
    return false
  }

  if (
    s.coldBrew?.tool &&
    ![
      'cold-tool',
      'cold-grind',
      'cold-use',
      'cold-confirm',
      'discard-cold-brew',
      'pos-add',
      'pos-update',
      'pos-remove',
      'pos-split',
      'pos-clear',
      'pos-pay',
      'pos-void',
      'close',
    ].includes(action.type)
  ) {
    fail(feedback('game.can-dispatch.7'))
    return false
  }

  if (
    s.supplyDelivery &&
    ![
      'place-supply',
      'return-supply',
      'pos-add',
      'pos-update',
      'pos-remove',
      'pos-split',
      'pos-clear',
      'pos-pay',
      'pos-void',
      'close',
    ].includes(action.type)
  ) {
    fail(feedback('game.can-dispatch.8'))
    return false
  }

  const cleaningAction = [
    'start-cleaning',
    'collect-cup',
    'drop-used-cups',
    'clean-tool',
    'clean-use',
    'clean-confirm',
    'leave-cleaning',
  ].includes(action.type)

  if (
    cleaningHandsBusy(s.cleaning) &&
    !cleaningAction &&
    !['pos-add', 'pos-update', 'pos-remove', 'pos-split', 'pos-clear', 'pos-pay', 'pos-void', 'close'].includes(
      action.type,
    )
  ) {
    fail(
      cupCount(s.cleaning!.heldCups)
        ? feedback('game.can-dispatch.9')
        : feedback('game.can-dispatch.10', String(STATIONS[s.cleaning!.station].name)),
    )
    return false
  }

  if (cleaningAction && (craftingHandsBusy(s) || washingHandsBusy(s.washing))) {
    fail(feedback('game.can-dispatch.11'))
    return false
  }

  if (
    washingHandsBusy(s.washing) &&
    [
      'take-cup',
      'pick-cup',
      'pick-vessel',
      'attach-sticker',
      'choose',
      'tool',
      'use-start',
      'confirm-craft',
      'serve',
      'start-preparation',
      'prep-tool',
      'prep-use',
      'prep-confirm',
      'take-batch',
      'take-cups',
      'start-cold-brew',
      'cold-grind',
      'cold-tool',
      'cold-use',
      'cold-confirm',
      'collect-cold-brew',
      'drip-prepare',
      'drip-filter',
      'drip-tool',
      'drip-use',
      'drip-confirm',
      'drip-grind',
      'drip-load',
      'drip-brew',
      'drip-mix',
    ].includes(action.type)
  ) {
    fail(s.washing?.stage === 'carrying' ? feedback('game.can-dispatch.12') : feedback('game.can-dispatch.13'))
    return false
  }

  return true
}
