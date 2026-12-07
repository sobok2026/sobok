import { finishServing } from '../../features/service/order-flow'
import { money } from '../../shared/format'
import { uid } from '../../shared/id'
import type { FoodAction } from '../commands'
import { type Feedback, feedback } from '../events'
import { say } from '../feedback'
import { craftingHandsBusy } from '../hands'
import { carriedBatch } from '../inventory/batches'
import { cupCount } from '../inventory/cups'
import type { GameDraft, WorkContext } from '../work-context'
import { FOODS, SHOWCASE_CAPACITY } from './catalog'
import { currentFood } from './rules'

function handsBusy(state: GameDraft) {
  return (
    craftingHandsBusy(state) ||
    !!carriedBatch(state) ||
    !!state.cupDelivery ||
    !!state.supplyDelivery ||
    !!state.coldBrew?.tool ||
    state.washing?.stage === 'carrying' ||
    !!state.washing?.spongeHeld ||
    !!state.cleaning?.clothHeld ||
    cupCount(state.cleaning?.heldCups) > 0 ||
    Object.values(state.drip).some((brew) => brew?.tool)
  )
}

export function handleFoodActions({ state }: WorkContext, action: FoodAction) {
  const fail = (message: Feedback) => say(state, message, 'error')

  if (action.type === 'food-buy') {
    const product = FOODS[action.productId]
    if (!product || state.foodBatches.length >= 1000) return
    if (state.cash < product.purchasePrice) return fail(feedback('food.handle-food-actions.1'))
    state.cash -= product.purchasePrice
    state.totals.foodPurchases += product.purchasePrice
    state.foodBatches.push({
      id: uid(),
      productId: product.id,
      quantity: product.purchaseQuantity,
      location: 'stock',
      receivedAt: state.time,
      expiresAt: state.time + product.storageHours * 3600,
      displayedAt: null,
    })
    say(
      state,
      feedback(
        'food.handle-food-actions.2',
        String(product.name),
        String(product.purchaseQuantity),
        String(money(product.purchasePrice)),
      ),
      'success',
    )
    return
  }

  if (action.type === 'food-display' || action.type === 'food-return' || action.type === 'food-discard') {
    const batch = state.foodBatches.find((batch) => batch.id === action.batchId)
    if (!batch || !Number.isInteger(action.quantity) || action.quantity < 1 || action.quantity > batch.quantity) return
    const product = FOODS[batch.productId]
    if (!product) return

    if (action.type === 'food-discard') {
      batch.quantity -= action.quantity
      state.totals.foodDisposed[product.id] = (state.totals.foodDisposed[product.id] ?? 0) + action.quantity
      state.trash += action.quantity
      state.foodBatches = state.foodBatches.filter((batch) => batch.quantity > 0)
      say(state, feedback('food.handle-food-actions.3', String(product.name), String(action.quantity)))
      return
    }

    if (batch.expiresAt <= state.time) return fail(feedback('food.handle-food-actions.4'))
    const location = action.type === 'food-display' ? 'showcase' : 'stock'
    if (batch.location === location) return
    const displayed = state.foodBatches
      .filter((batch) => batch.location === 'showcase')
      .reduce((sum, batch) => sum + batch.quantity, 0)
    if (location === 'showcase' && displayed + action.quantity > SHOWCASE_CAPACITY)
      return fail(feedback('food.handle-food-actions.5', String(SHOWCASE_CAPACITY)))

    if (batch.quantity > action.quantity && state.foodBatches.length >= 1000)
      return fail(feedback('food.handle-food-actions.6'))
    batch.quantity -= action.quantity
    const endOfDay = Math.floor(state.time / 86400) * 86400 + 86400
    state.foodBatches.push({
      ...batch,
      id: uid(),
      quantity: action.quantity,
      location,
      displayedAt: batch.displayedAt ?? (location === 'showcase' ? state.time : null),
      expiresAt: location === 'showcase' ? Math.min(batch.expiresAt, endOfDay) : batch.expiresAt,
    })
    state.foodBatches = state.foodBatches.filter((batch) => batch.quantity > 0)
    say(
      state,
      feedback(
        'food.handle-food-actions.7',
        String(product.name),
        String(action.quantity),
        String(location === 'showcase' ? '진열했어요.' : '냉장고로 옮겼어요. 진열한 푸드의 기한은 유지돼요.'),
      ),
    )
    return
  }

  const line = currentFood(state)

  if (action.type === 'food-pick') {
    if (!line || state.foodWork || handsBusy(state)) return fail(feedback('food.handle-food-actions.8'))
    const batch = state.foodBatches.find((batch) => batch.id === action.batchId)
    if (batch?.location !== 'showcase' || batch.productId !== line.productId || batch.quantity < 1)
      return fail(feedback('food.handle-food-actions.9'))
    if (batch.expiresAt <= state.time) return fail(feedback('food.handle-food-actions.10'))
    batch.quantity--
    state.foodWork = {
      lineId: line.id,
      productId: line.productId,
      expiresAt: batch.expiresAt,
      stage: 'picked',
      location: 'hand',
      heatingEndsAt: null,
      packaging: null,
    }
    state.foodBatches = state.foodBatches.filter((batch) => batch.quantity > 0)
    say(state, feedback('food.handle-food-actions.11', String(FOODS[line.productId].name)))
    return
  }

  const food = state.foodWork
  if (!food || !line || food.lineId !== line.id) return

  if (action.type === 'food-discard-work') {
    state.totals.foodDisposed[food.productId] = (state.totals.foodDisposed[food.productId] ?? 0) + 1
    state.trash++
    state.foodWork = null
    say(state, feedback('food.handle-food-actions.12'))
    return
  }

  if (food.expiresAt <= state.time) return fail(feedback('food.handle-food-actions.13'))

  if (action.type === 'food-move') {
    if (food.stage === 'heating') return fail(feedback('food.handle-food-actions.14'))
    if (action.location === 'hand' && handsBusy(state)) return fail(feedback('food.handle-food-actions.15'))
    if (food.location !== 'hand' && action.location !== 'hand') return fail(feedback('food.handle-food-actions.16'))
    food.location = action.location
    say(
      state,
      action.location === 'hand' ? feedback('food.handle-food-actions.17') : feedback('food.handle-food-actions.18'),
    )
    return
  }

  if (action.type === 'food-heat') {
    if (
      food.location !== 'food-oven' ||
      food.stage !== 'picked' ||
      !line.warmed ||
      !FOODS[food.productId].heatingSeconds
    )
      return fail(feedback('food.handle-food-actions.19'))
    food.stage = 'heating'
    food.heatingEndsAt = state.time + FOODS[food.productId].heatingSeconds
    say(state, feedback('food.handle-food-actions.20'))
    return
  }

  if (action.type === 'food-pack') {
    if (food.location !== 'pickup' || food.stage === 'heating' || (line.warmed && food.stage !== 'heated'))
      return fail(feedback('food.handle-food-actions.21'))
    if (action.packaging !== line.options.packaging) return fail(feedback('food.handle-food-actions.22'))
    food.packaging = action.packaging
    food.stage = 'packed'
    say(
      state,
      line.service === 'dine-in' && action.packaging === 'none'
        ? feedback('food.handle-food-actions.23')
        : feedback('food.handle-food-actions.24'),
    )
    return
  }

  if (action.type === 'food-serve') {
    if (food.location !== 'pickup' || food.stage !== 'packed' || state.customer?.stage !== 'pickup')
      return fail(feedback('food.handle-food-actions.25'))
    line.served++
    state.totals.foodServed++
    state.foodWork = null
    say(state, feedback('food.handle-food-actions.26'), 'success')
    finishServing(state)
  }
}
