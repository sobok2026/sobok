import { INGREDIENTS, ingredientLifetime } from '../../content/ingredients'
import { expiryAt } from '../../content/lifetime'
import { STATIONS } from '../../content/stations'
import type { Action } from '../commands'
import { type Feedback, feedback } from '../events'
import { say } from '../feedback'
import { craftingHandsBusy } from '../hands'
import { washingHandsBusy } from '../housekeeping/washing/rules'
import type { WorkContext } from '../work-context'
import {
  BAR_BATCH_CAPACITY,
  barBatchCount,
  batchHome,
  batchOrigin,
  carriedBatch,
  isSealed,
  materialHome,
  packStorage,
  reserveStorage,
} from './batches'
import { CUP_NAMES, CUP_SUPPLY } from './cups'
import { addAmounts, newBatch } from './inventory'
import { checkLabel } from './labels'
import { SUPPLIES, SUPPLY_CAPACITY, SUPPLY_PACK, SUPPLY_PRICE } from './supplies'

export function handleStockActions(
  work: WorkContext,
  action: Extract<
    Action,
    {
      type:
        | 'take-cups'
        | 'place-cups'
        | 'return-cups'
        | 'buy-cups'
        | 'take-supply'
        | 'place-supply'
        | 'return-supply'
        | 'buy-supply'
        | 'open-batch'
        | 'label-batch'
        | 'set-batch-storage'
        | 'take-batch'
        | 'return-batch'
        | 'store-batch'
        | 'shelve-pack'
        | 'discard-batch'
        | 'buy'
    }
  >,
) {
  const s = work.state
  const fail = (text: Feedback) => say(s, text, 'error')

  switch (action.type) {
    case 'take-cups': {
      if (craftingHandsBusy(s) || washingHandsBusy(s.washing)) {
        fail(feedback('inventory.take-cups.1'))
        break
      }
      const stock = s.disposableCups[action.kind]
      const amount = Math.min(CUP_SUPPLY.refill, stock.reserve, Math.max(0, CUP_SUPPLY.barCapacity - stock.bar))

      if (!amount) {
        fail(feedback('inventory.take-cups.2'))
        break
      }

      stock.reserve -= amount
      s.cupDelivery = { kind: action.kind, amount }
      say(s, feedback('inventory.take-cups.3', String(CUP_NAMES[action.kind]), String(amount)))
      break
    }
    case 'place-cups': {
      const delivery = s.cupDelivery
      if (!delivery) break
      const stock = s.disposableCups[delivery.kind]
      const amount = Math.min(delivery.amount, Math.max(0, CUP_SUPPLY.barCapacity - stock.bar))
      if (!amount) {
        fail(feedback('inventory.place-cups.1'))
        break
      }

      stock.bar += amount
      delivery.amount -= amount
      say(s, feedback('inventory.place-cups.2', String(CUP_NAMES[delivery.kind]), String(amount)), 'success')
      if (!delivery.amount) s.cupDelivery = null
      break
    }
    case 'return-cups': {
      if (!s.cupDelivery) break
      s.disposableCups[s.cupDelivery.kind].reserve += s.cupDelivery.amount
      s.cupDelivery = null
      say(s, feedback('inventory.return-cups.1'))
      break
    }
    case 'buy-cups':
      if (s.cash < CUP_SUPPLY.price) {
        fail(feedback('inventory.buy-cups.1'))
        break
      }

      if (s.disposableCups[action.kind].reserve >= CUP_SUPPLY.reserveLimit) {
        fail(feedback('inventory.buy-cups.2'))
        break
      }

      s.cash -= CUP_SUPPLY.price
      s.totals.cupPurchases += CUP_SUPPLY.price
      s.disposableCups[action.kind].reserve += CUP_SUPPLY.pack
      say(s, feedback('inventory.buy-cups.3', String(CUP_NAMES[action.kind]), String(CUP_SUPPLY.pack)), 'success')
      break
    case 'take-supply': {
      if (craftingHandsBusy(s) || washingHandsBusy(s.washing)) {
        fail(feedback('inventory.take-cups.1'))
        break
      }

      const supply = s.supplies[action.supply]
      const amount = Math.min(SUPPLY_CAPACITY - supply.bar, supply.stock)

      if (!amount) {
        fail(supply.bar >= SUPPLY_CAPACITY ? feedback('inventory.take-supply.1') : feedback('inventory.take-supply.2'))
        break
      }

      supply.stock -= amount
      s.supplyDelivery = { supply: action.supply, amount }
      say(
        s,
        feedback(
          'inventory.take-supply.3',
          String(SUPPLIES[action.supply].name),
          String(amount),
          String(SUPPLIES[action.supply].unit),
        ),
      )
      break
    }
    case 'place-supply': {
      const delivery = s.supplyDelivery
      if (!delivery) {
        break
      }
      const supply = s.supplies[delivery.supply]
      const amount = Math.min(SUPPLY_CAPACITY - supply.bar, delivery.amount)
      if (!amount) {
        fail(feedback('inventory.place-supply.1'))
        break
      }
      supply.bar += amount
      delivery.amount -= amount
      if (!delivery.amount) s.supplyDelivery = null
      say(
        s,
        feedback(
          'inventory.place-supply.2',
          String(SUPPLIES[delivery.supply].name),
          String(amount),
          String(SUPPLIES[delivery.supply].unit),
        ),
        'success',
      )
      break
    }
    case 'return-supply':
      if (!s.supplyDelivery) {
        break
      }
      s.supplies[s.supplyDelivery.supply].stock += s.supplyDelivery.amount
      s.supplyDelivery = null
      say(s, feedback('inventory.return-supply.1'))
      break
    case 'buy-supply':
      if (s.cash < SUPPLY_PRICE) {
        fail(feedback('inventory.buy-supply.1'))
        break
      }

      s.cash -= SUPPLY_PRICE
      s.supplies[action.supply].stock += SUPPLY_PACK
      s.totals.supplyPurchases[action.supply] = (s.totals.supplyPurchases[action.supply] ?? 0) + SUPPLY_PRICE
      say(
        s,
        feedback(
          'inventory.buy-supply.2',
          String(SUPPLIES[action.supply].name),
          String(SUPPLY_PACK),
          String(SUPPLIES[action.supply].unit),
        ),
        'success',
      )
      break
    case 'open-batch': {
      const batch = s.batches.find((b) => b.id === action.id)
      if (!batch || !isSealed(batch) || (batch.location !== 'fridge' && batch.location !== 'stock')) {
        break
      }
      batch.openedAt = s.time
      batch.expiresAt = expiryAt(s.time, INGREDIENTS[batch.ingredient].lifetime)
      batch.labelled = false
      say(s, feedback('inventory.open-batch.1', String(INGREDIENTS[batch.ingredient].name)))
      break
    }
    case 'set-batch-storage': {
      const batch = s.batches.find((item) => item.id === action.id)
      if (!batch || isSealed(batch) || batch.amount <= 0 || batch.openedAt === null) break
      if (batch.location === 'hand' || batch.location === 'bar' || batchHome(batch) !== action.station) {
        fail(feedback('inventory.set-batch-storage.1'))
        break
      }
      if (!INGREDIENTS[batch.ingredient].storageLifetimes?.[action.storage] || batch.storage === action.storage) break
      if (batch.expiresAt !== null && batch.expiresAt <= s.time) {
        fail(feedback('inventory.set-batch-storage.2'))
        break
      }
      const expiresAt = Math.min(
        expiryAt(batch.openedAt, ingredientLifetime(batch.ingredient, action.storage)),
        batch.ingredientExpiresAt ?? Infinity,
      )
      if (expiresAt <= s.time) {
        fail(feedback('inventory.set-batch-storage.3'))
        break
      }

      batch.storage = action.storage
      // A longer cold-storage deadline starts applying only once the container is put away.
      batch.expiresAt = Math.min(batch.expiresAt ?? expiresAt, expiresAt)
      batch.labelled = false
      say(s, feedback('inventory.set-batch-storage.4'))
      break
    }
    case 'label-batch': {
      const batch = s.batches.find((b) => b.id === action.id)
      if (!batch || batch.amount <= 0 || isSealed(batch) || batch.labelled) {
        break
      }

      if (
        batch.location !== action.station ||
        !['fridge', 'stock', 'prep', 'cold-prep', 'urn', 'grinder'].includes(batch.location)
      ) {
        fail(feedback('inventory.label-batch.1'))
        break
      }

      if (batch.expiresAt !== null && batch.expiresAt <= s.time) {
        fail(feedback('inventory.label-batch.2'))
        break
      }

      const wrong = checkLabel(batch, action.until)
      if (wrong) {
        fail(wrong)
        break
      }

      batch.labelled = true
      say(
        s,
        INGREDIENTS[batch.ingredient].prepared
          ? feedback('inventory.label-batch.4')
          : feedback('inventory.label-batch.5'),
        'success',
      )
      break
    }
    case 'take-batch': {
      const batch = s.batches.find((item) => item.id === action.id)
      if (!batch || batch.location === 'hand' || batchHome(batch) !== action.station) {
        break
      }
      if (batch.ingredient === 'todays-coffee') {
        fail(feedback('inventory.take-batch.1'))
        break
      }

      if (craftingHandsBusy(s)) {
        fail(feedback('cold-brew.start-cold-brew.2'))
        break
      }

      if (
        isSealed(batch) ||
        !batch.labelled ||
        (batch.expiresAt !== null && batch.expiresAt <= s.time) ||
        batch.amount <= 0
      ) {
        fail(
          batch.expiresAt !== null && batch.expiresAt <= s.time
            ? feedback('inventory.take-batch.2')
            : feedback('inventory.take-batch.3'),
        )
        break
      }

      batch.carryFrom = batch.location
      batch.location = 'hand'
      say(s, feedback('inventory.take-batch.4', String(INGREDIENTS[batch.ingredient].name)))
      break
    }
    case 'return-batch': {
      const batch = carriedBatch(s)

      if (!batch || action.station !== batchOrigin(batch)) {
        fail(feedback('inventory.return-batch.1'))
        break
      }

      batch.location = batch.carryFrom ?? (batch.ingredient === 'cold-brew' ? 'cold-prep' : 'prep')
      batch.carryFrom = null
      say(s, feedback('inventory.return-batch.2'))
      break
    }
    case 'store-batch': {
      const batch = s.batches.find((b) => b.id === action.id)
      if (!batch || batch.amount <= 0 || batch.location !== 'hand' || isSealed(batch)) {
        break
      }

      const barPlace = materialHome(batch.ingredient, batch.storage)
      const reservePlace = reserveStorage(batch)
      if (action.station !== barPlace && action.station !== reservePlace) {
        fail(feedback('inventory.store-batch.1'))
        break
      }

      if (batch.expiresAt !== null && batch.expiresAt <= s.time) {
        fail(feedback('inventory.store-batch.2'))
        break
      }

      if (action.station === barPlace && barBatchCount(s, batch.ingredient) >= BAR_BATCH_CAPACITY) {
        fail(
          feedback('inventory.store-batch.3', String(INGREDIENTS[batch.ingredient].name), String(BAR_BATCH_CAPACITY)),
        )
        break
      }
      if (!batch.labelled) {
        fail(feedback('inventory.store-batch.4'))
        break
      }

      batch.location = action.station === barPlace ? 'bar' : reservePlace
      if (batch.openedAt !== null && INGREDIENTS[batch.ingredient].storageLifetimes) {
        batch.expiresAt = Math.min(
          expiryAt(batch.openedAt, ingredientLifetime(batch.ingredient, batch.storage)),
          batch.ingredientExpiresAt ?? Infinity,
        )
      }
      batch.carryFrom = null
      if (s.preparation?.batchId === batch.id) {
        s.preparation = null
      }
      if (s.coldBrew?.batchId === batch.id) {
        s.coldBrew = null
      }
      const destination = batch.location === 'bar' ? '바 보충' : '백룸 보관'
      say(
        s,
        feedback('inventory.store-batch.5', String(INGREDIENTS[batch.ingredient].name), String(destination)),
        'success',
      )
      break
    }
    case 'shelve-pack': {
      const pack = carriedBatch(s)
      if (!pack || !isSealed(pack)) {
        break
      }
      const definition = INGREDIENTS[pack.ingredient]
      const place = packStorage(pack.ingredient)

      if (action.station !== 'fridge' && action.station !== 'stock') {
        fail(feedback('inventory.shelve-pack.1'))
        break
      }

      if (action.station !== place) {
        fail(feedback('inventory.shelve-pack.2'))
        break
      }

      pack.location = place
      pack.carryFrom = null
      say(s, feedback('inventory.shelve-pack.3', String(definition.name), String(STATIONS[place].name)), 'success')
      break
    }
    case 'discard-batch': {
      const batch = s.batches.find((b) => b.id === action.id)
      if (!batch || batch.amount <= 0) {
        break
      }

      if (action.station !== batchHome(batch)) {
        fail(feedback('inventory.discard-batch.1'))
        break
      }

      addAmounts(s.totals.disposed, { [batch.ingredient]: batch.amount })
      batch.amount = 0
      if (s.preparation?.batchId === batch.id) {
        s.preparation = null
      }
      if (s.coldBrew?.batchId === batch.id) {
        s.coldBrew = null
      }
      s.trash++
      say(s, feedback('inventory.discard-batch.2'))
      break
    }
    case 'buy': {
      const ingredient = INGREDIENTS[action.ingredient]

      if (ingredient.prepared) {
        fail(feedback('inventory.buy.1'))
        break
      }

      if (s.batches.filter((b) => isSealed(b) && b.ingredient === action.ingredient).length >= 3) {
        fail(feedback('inventory.buy.2'))
        break
      }

      if (craftingHandsBusy(s) || washingHandsBusy(s.washing)) {
        fail(feedback('inventory.take-cups.1'))
        break
      }

      if (s.cash < ingredient.price) {
        fail(feedback('inventory.buy.3'))
        break
      }

      s.cash -= ingredient.price
      addAmounts(s.totals.purchases, { [action.ingredient]: ingredient.price })
      s.batches.push(newBatch(action.ingredient, ingredient.pack, s.time, 'hand', true))
      say(s, feedback('inventory.buy.4', String(ingredient.name)))
      break
    }
  }
}
