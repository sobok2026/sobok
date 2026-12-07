import { staffStartPosition } from '../../content/stations'
import { customerLeave } from '../../features/service/customer'
import { nextCustomer } from '../../features/service/order-flow'
import { advanceGameClock } from '../clock'
import type { Action } from '../commands'
import { settleIce } from '../equipment/ice/rules'
import { type Feedback, feedback } from '../events'
import { say } from '../feedback'
import { completeJobs } from '../jobs'
import type { WorkContext } from '../work-context'
import { closingTasks, emptyTotals } from './rules'

export function handleShiftActions(
  work: WorkContext,
  action: Extract<Action, { type: 'close' | 'finish' | 'next-day' }>,
) {
  const s = work.state
  const fail = (text: Feedback) => say(s, text, 'error')

  switch (action.type) {
    case 'close':
      if (s.waitingOrders.length || (s.sale?.acceptedAt != null && s.sale.paidAt === null)) {
        fail(feedback('shift.close.1'))
        break
      }
      if (s.sale?.paidAt === null && s.sale.payments.length) {
        fail(feedback('shift.close.2'))
        break
      }

      s.phase = 'closing'

      if (s.customer && !s.customer.visit && s.sale?.acceptedAt == null) {
        s.sale = null
        customerLeave(s.customer)
      }

      say(s, feedback('shift.close.3'))
      break
    case 'finish': {
      const tasks = closingTasks(s)

      if (s.phase !== 'closing') {
        fail(feedback('shift.finish.1'))
        break
      }

      if (tasks.length) {
        fail(feedback('shift.finish.2', String(tasks.join(', '))))
        break
      }

      s.phase = 'summary'
      say(s, feedback('shift.finish.3'), 'success')
      break
    }
    case 'next-day': {
      const next = Date.UTC(2026, 8, 1 + s.day, 9) / 1000
      s.day++
      advanceGameClock(work, Math.max(next, s.time + 3600) - s.time, 0, false)
      s.phase = 'open'
      s.sale = null
      nextCustomer(s)
      s.totals = emptyTotals(s.cash)
      s.position = staffStartPosition()
      s.batches = s.batches.filter((b) => b.amount > 0)
      completeJobs(work)
      settleIce(s)
      say(s, feedback('shift.next-day.1'), 'success')
      break
    }
  }
}
