import { CUSTOMER_HABITS } from '../../content/customers'
import { type Costs, INGREDIENTS } from '../../content/ingredients'
import { recipeCup, recipeFor } from '../../content/recipes'
import type { Action } from '../../game/commands'
import { type Feedback, feedback } from '../../game/events'
import { say } from '../../game/feedback'
import { cupService } from '../../game/inventory/cups'
import { addAmounts } from '../../game/inventory/inventory'
import { nextStep } from '../../game/production/drink/rules'
import type { WorkContext } from '../../game/work-context'
import { finishServing } from './order-flow'
import { currentTicket } from './orders'

export function handleOrderActions(work: WorkContext, action: Extract<Action, { type: 'serve' }>) {
  const s = work.state
  const fail = (text: Feedback) => say(s, text, 'error')

  switch (action.type) {
    case 'serve': {
      if (s.customer?.stage !== 'pickup' || s.customer.visit || s.customer.orderNumber !== s.orderNumber) {
        fail(s.customer?.stage === 'to-pickup' ? feedback('service.serve.1') : feedback('service.serve.2'))
        break
      }

      const ticket = currentTicket(s)

      if (!ticket || !s.cup || nextStep(s)) {
        fail(feedback('service.serve.3'))
        break
      }

      if (s.cup.craft.location !== 'pickup' || s.cup.craft.tool || s.preparation?.tool) {
        fail(feedback('service.serve.4'))
        break
      }

      if (s.cup.craft.fault) {
        fail(feedback('service.serve.5'))
        break
      }

      if (
        s.cup.recipe !== ticket.recipe ||
        s.cup.orderLineId !== ticket.id ||
        s.cup.craft.kind !== recipeCup(ticket.recipe, ticket.size, ticket.service)
      ) {
        fail(feedback('service.serve.6'))
        break
      }

      const servingVessel = recipeFor(
        s.cup.recipe,
        s.cup.craft.size,
        cupService(s.cup.craft.kind),
        s.cup.craft.customizations,
      ).vesselId
      const leftovers: Costs = { ...s.cup.craft.stockHeld }

      for (const [id, vessel] of Object.entries(s.cup.craft.vessels)) {
        if (id === servingVessel) {
          continue
        }

        for (const layer of vessel.layers) {
          if (INGREDIENTS[layer.materialId]) {
            leftovers[layer.materialId] = (leftovers[layer.materialId] ?? 0) + layer.quantity
          }
        }
      }

      addAmounts(s.totals.disposed, leftovers)
      ticket.served++
      s.totals.served++
      s.cup = null

      if (currentTicket(s)) {
        say(s, feedback('service.serve.7'), 'success')
        break
      }

      if (Math.random() < CUSTOMER_HABITS.stain) {
        s.dirtyBar = Math.min(3, s.dirtyBar + 1)
        if (s.cleaning?.station === 'mix') {
          s.cleaning.progress = 0
        }
      }

      finishServing(s)
      break
    }
  }
}
