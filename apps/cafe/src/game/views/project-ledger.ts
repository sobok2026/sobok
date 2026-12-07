import { INGREDIENTS, ingredientIds } from '../../content/ingredients'
import { STATIONS, type StationId } from '../../content/stations'
import { CUSTOMER_STATUS } from '../../features/service/customer'
import { outstandingCredit } from '../../features/service/payments'
import { formatQuantity, money } from '../../shared/format'
import { FOODS } from '../food/catalog'
import { SUPPLIES, supplyIds } from '../inventory/supplies'
import type { LedgerView, TaskView } from '../player-api'
import { shiftTasks } from '../shift/rules'
import type { GameState } from '../state'

export function projectLedger(state: GameState): LedgerView {
  const t = state.totals
  const purchases = ingredientIds
    .filter((id) => t.purchases[id])
    .map((id) => ({ label: INGREDIENTS[id].name, amount: t.purchases[id]! }))

  for (const [label, amount] of [
    ['컵', t.cupPurchases],
    ['콜드 브루 원두', t.coldBrewPurchases],
    ['푸드', t.foodPurchases],
  ] as const)
    if (amount) purchases.push({ label, amount })

  for (const id of supplyIds)
    if (t.supplyPurchases[id]) purchases.push({ label: SUPPLIES[id].name, amount: t.supplyPurchases[id]! })

  const spent = purchases.reduce((sum, item) => sum + item.amount, 0)
  const details: LedgerView['details'] = []
  if (purchases.length)
    details.push({
      title: '입고 내역',
      rows: purchases.map((item) => ({ label: item.label, value: money(item.amount) })),
    })
  const waste = ingredientIds
    .filter((id) => (t.disposed[id] ?? 0) > 0)
    .map((id) => ({ label: INGREDIENTS[id].name, value: formatQuantity(t.disposed[id]!, INGREDIENTS[id].unit) }))
  if (t.coldBrewDiscardedBeans) waste.push({ label: '콜드 브루 원두', value: `${t.coldBrewDiscardedBeans}lb` })
  if (t.wastedCups) waste.push({ label: '폐기한 일회용 컵', value: `${t.wastedCups}개` })
  if (waste.length) details.push({ title: '재료·음료 폐기', rows: waste })
  const foodWaste = Object.entries(t.foodDisposed).map(([id, amount]) => ({
    label: FOODS[id]?.name ?? id,
    value: `${amount}개`,
  }))
  if (foodWaste.length) details.push({ title: '푸드 폐기', rows: foodWaste })
  const supplies = supplyIds
    .filter((id) => t.suppliesUsed[id])
    .map((id) => ({ label: SUPPLIES[id].name, value: `${t.suppliesUsed[id]}${SUPPLIES[id].unit}` }))
  if (supplies.length) details.push({ title: '소모품 사용량', rows: supplies })
  const seen = new Set<string>()
  const tasks = shiftTasks(state).flatMap((task) => {
    const id = `${task.place}:${task.task}`
    if (seen.has(id)) return []
    seen.add(id)
    const station = Object.entries(STATIONS).find(([, value]) => value.name === task.place)?.[0] as
      | StationId
      | undefined
    return [{ id, ...task, station } satisfies TaskView]
  })

  return {
    day: state.day,
    phase: state.phase,
    headline: [
      ['판매액', money(t.revenue)],
      ['전달한 음료', `${t.served}잔`],
      ['전달한 푸드', `${t.foodServed}개`],
      ['준비한 배치', `${t.prepared}회`],
      ['세척한 용기', `${t.washed}개`],
      ['마친 청소', `${t.cleaned}회`],
    ].map(([label, value]) => ({ label, value })),
    balances: [
      ['시작 잔액', t.openingCash],
      ['현금 판매', t.cashSales],
      ['카드 판매', t.cardSales],
      ['기타 수단 판매', t.otherSales],
      ['외상 판매', t.creditSales],
      ['외상 회수', t.creditCollected],
      ['미수금 잔액', state.transactions.reduce((sum, transaction) => sum + outstandingCredit(transaction), 0)],
      ['할인', t.discounts],
      ['컵보증금', t.deposits],
      ['입고 지출', spent],
      ['운영 자금 증감', state.cash - t.openingCash],
      ['현재 잔액', state.cash],
    ].map(([label, value]) => ({ label: String(label), value: money(Number(value)) })),
    details,
    tasks,
    customer: state.customer ? CUSTOMER_STATUS[state.customer.stage] : null,
  }
}
