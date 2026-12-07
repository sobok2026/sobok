import { RECIPES } from '../../content/recipes'
import { type CupSurfaceId, STATIONS } from '../../content/stations'
import { feedback } from '../../game/events'
import { say } from '../../game/feedback'
import { cupSurface } from '../../game/housekeeping/cleaning/rules'
import type { ReusableCupCounts } from '../../game/inventory/cups'
import { SUPPLIES, type SupplyId } from '../../game/inventory/supplies'
import type { GameState } from '../../game/state'
import type { WorkContext } from '../../game/work-context'
import {
  CUSTOMER_SECONDS,
  customerLeave,
  customerToReturn,
  customerToTable,
  customerWait,
  customerWalking,
  moveCustomer,
} from './customer'
import { nextCustomer } from './order-flow'
import { customerCupCounts } from './orders'

function customerSurface(s: GameState, station: CupSurfaceId, cups: ReusableCupCounts | null, dirty: boolean) {
  const surface = cupSurface(s, station)
  if (cups) {
    for (const [kind, count] of Object.entries(cups)) surface.cups[kind as keyof ReusableCupCounts] += count
  }

  if (dirty) {
    surface.dirty = true
    if (s.cleaning?.station === station) {
      s.cleaning.progress = 0
    }
  }
}

export function advanceCustomer(work: WorkContext, seconds: number) {
  const s = work.state
  const customer = s.customer
  if (!customer) {
    return
  }

  if (customerWalking(customer)) {
    if (!moveCustomer(customer, seconds)) {
      return
    }

    switch (customer.stage) {
      case 'entering':
        customerWait(customer, 'ordering')
        customer.yaw = Math.PI
        say(s, feedback('service.entering.1'))
        break
      case 'to-pickup':
        customerWait(customer, 'pickup')
        customer.yaw = Math.PI
        say(s, feedback('service.to-pickup.1'))
        break
      case 'to-payment':
        customerWait(customer, 'payment')
        customer.yaw = Math.PI
        say(s, feedback('service.to-payment.1'))
        break
      case 'to-condiment':
        customerWait(customer, 'condiment')
        customer.yaw = Math.atan2(
          STATIONS.supplies.x - customer.position[0],
          STATIONS.supplies.z - customer.position[1],
        )
        break
      case 'to-table':
        customerWait(customer, 'drinking')
        customer.yaw = 0
        break
      case 'to-return':
        customerWait(customer, 'returning')
        customer.yaw = Math.atan2(
          STATIONS.condiment.x - customer.position[0],
          STATIONS.condiment.z - customer.position[1],
        )
        break
      case 'leaving':
        nextCustomer(s)
        say(s, feedback('service.leaving.1', String(nextCustomerMessage(s))))
        break
    }

    return
  }

  if (!customer.visit) {
    return
  }
  customer.elapsed += seconds

  if (customer.stage === 'condiment' && customer.elapsed >= CUSTOMER_SECONDS.condiment) {
    const supplies: SupplyId[] = ['napkins']

    for (const item of customer.items)
      if (RECIPES[item.recipe].temperature === 'iced') {
        for (let count = 0; count < item.quantity; count++) supplies.push('straws')
      }

    if (customer.visit.usesSugar) {
      supplies.push('sugar')
    }
    const missing: string[] = []

    for (const id of supplies) {
      if (s.supplies[id].bar > 0) {
        s.supplies[id].bar--
        s.totals.suppliesUsed[id] = (s.totals.suppliesUsed[id] ?? 0) + 1
      } else {
        missing.push(SUPPLIES[id].name)
      }
    }

    if (missing.length) {
      say(s, feedback('service.advance-customer.1', String(missing.join('·'))))
    }

    if ([...customer.items, ...customer.foodItems].every((item) => item.service === 'takeout')) {
      customerLeave(customer)
    } else {
      customerToTable(customer)
    }
  } else if (customer.stage === 'drinking' && customer.visit.table && customer.elapsed >= CUSTOMER_SECONDS.drinking) {
    customerSurface(
      s,
      customer.visit.table,
      customer.visit.returnCup ? null : customerCupCounts(s),
      customer.visit.dirtyTable,
    )

    if (customer.visit.returnCup) {
      customerToReturn(customer)
    } else {
      say(s, feedback('service.advance-customer.2', String(STATIONS[customer.visit.table].name)))
      customerLeave(customer)
    }
  } else if (customer.stage === 'returning' && customer.elapsed >= CUSTOMER_SECONDS.returning) {
    customerSurface(s, 'condiment', customerCupCounts(s), customer.visit.dirtyReturn)
    say(s, feedback('service.advance-customer.3'))
    customerLeave(customer)
  }
}

function nextCustomerMessage(s: GameState) {
  if (s.customer) {
    return '다음 손님이 들어오고 있어요.'
  }
  if (s.phase === 'open') {
    return '주문 가능한 메뉴가 없어 손님을 기다리고 있어요.'
  }
  return '마지막 손님이 나갔어요. 남은 정리를 마쳐주세요.'
}
