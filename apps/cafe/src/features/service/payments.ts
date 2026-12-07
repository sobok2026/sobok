import { feedback } from '../../game/events'
import { say } from '../../game/feedback'
import { foodOrderAvailable } from '../../game/food/rules'
import type { GameState, Sale, Transaction } from '../../game/state'
import type { GameDraft } from '../../game/work-context'
import { money } from '../../shared/format'
import { benefitsError } from './benefits'
import { type Payment, type PaymentInput, paymentAllowsChange, paymentMethods, paymentSchema } from './checkout-model'
import { cardOwner } from './members'
import { acceptOrder } from './order-flow'
import { orderMatchesRequest, salePaid, saleTotal } from './orders'
import { quoteSale } from './pricing'
import { recordTransaction } from './transactions'

export const outstandingCredit = (transaction: Transaction) =>
  transaction.payments.reduce((sum, payment) => sum + (payment.method === 'credit' ? payment.amount : 0), 0) -
  transaction.settlements.reduce((sum, payment) => sum + payment.amount, 0)

export function paymentError(state: GameState, input: PaymentInput, remaining: number) {
  if (
    !paymentMethods.includes(input.method) ||
    !Number.isSafeInteger(input.tendered) ||
    input.tendered <= 0 ||
    input.tendered > 100000000 ||
    remaining <= 0
  )
    return '결제 금액을 확인해주세요.'
  if (!paymentAllowsChange(input.method) && input.tendered > remaining) return '결제금액은 남은 금액을 넘을 수 없어요.'
  if (!['cash', 'credit'].includes(input.method) && !input.reference)
    return '리더기/스캐너로 결제수단을 먼저 확인해주세요.'
  if (
    !Number.isInteger(input.installments) ||
    input.installments < 0 ||
    input.installments > 24 ||
    input.installments === 1
  )
    return '할부 개월을 확인해주세요.'
  if (input.installments && (input.method !== 'card' || input.tendered < 50000))
    return '5만원 이상 신용카드 결제에서 할부를 선택할 수 있어요.'

  if (input.method === 'starbucks-card') {
    const account = input.cardId ? cardOwner(state, input.cardId) : null
    if (!account) return '인식한 카드가 없어요.'
    if (account.card.balance < input.tendered) return `카드 잔액이 부족해요. 사용 가능 ${money(account.card.balance)}`
  } else if (input.cardId !== null) return '결제수단과 카드 정보가 맞지 않아요.'

  if (input.method === 'gift-certificate') {
    if (![5000, 10000, 50000, 100000, 300000, 500000].includes(input.tendered)) return '상품권 권종을 선택해주세요.'
    const minimum = input.tendered <= 10000 ? 0.8 : 0.6
    if (remaining < input.tendered * minimum)
      return `이 상품권은 권면금액의 ${minimum * 100}% 이상 사용해야 거스름돈을 받을 수 있어요.`
  }

  const payment = { ...input, amount: Math.min(remaining, input.tendered) }
  if (!paymentSchema.safeParse(payment).success) return '결제수단 정보를 확인해주세요.'
  return null
}

function debitCard(state: GameState, payment: Payment) {
  if (payment.method !== 'starbucks-card' || !payment.cardId) return
  const account = cardOwner(state, payment.cardId)
  if (account) account.card.balance -= payment.amount
}

export function reversePendingPayment(state: GameState, id: string) {
  const sale = state.sale
  if (!sale || sale.paidAt !== null) return
  const payment = sale.payments.find((payment) => payment.id === id)
  if (!payment) return

  if (payment.method === 'starbucks-card' && payment.cardId) {
    const account = cardOwner(state, payment.cardId)
    if (account) account.card.balance += payment.amount
  }

  sale.payments = sale.payments.filter((payment) => payment.id !== id)
  if (!sale.payments.length) sale.benefitsCheckedAt = null
}

export function completeSale(state: GameDraft) {
  const sale = state.sale
  if (!sale || sale.paidAt !== null || salePaid(sale) !== saleTotal(sale) || !orderMatchesRequest(state)) return
  const error = benefitsError(state, sale, sale.benefits)
  if (error) return say(state, feedback('service.leaving.1', String(error)), 'error')
  if (sale.acceptedAt === null && !foodOrderAvailable(state))
    return say(state, feedback('service.complete-sale.1'), 'error')
  sale.benefitsCheckedAt ??= state.time
  sale.acceptedAt ??= state.time
  sale.paidAt = state.time
  recordTransaction(state, sale)
  const deposits = sale.lines.reduce((sum, line) => sum + line.options.cupDeposit * line.quantity, 0)
  state.totals.discounts += quoteSale(sale).discount
  state.totals.deposits += deposits
  state.totals.revenue += saleTotal(sale) - deposits

  for (const payment of sale.payments) {
    if (payment.method === 'credit') state.totals.creditSales += payment.amount
    else {
      state.cash += payment.amount

      if (payment.method === 'cash') state.totals.cashSales += payment.amount
      else if (payment.method === 'card') state.totals.cardSales += payment.amount
      else state.totals.otherSales += payment.amount
    }
  }

  consumeBenefits(state, sale)
  acceptOrder(state)
  say(state, feedback('service.complete-sale.2'), 'success')
}

function consumeBenefits(state: GameState, sale: Sale) {
  const member = state.members.find((member) => member.id === sale.benefits.memberId)
  const coupons = [...state.members.flatMap((member) => member.coupons), ...(state.customer?.paperCoupons ?? [])]

  for (const applied of sale.benefits.coupons) {
    const coupon = coupons.find((coupon) => coupon.id === applied.coupon.id)
    if (coupon) coupon.usedAt = state.time
  }

  if (member && sale.benefits.telecom)
    member.telecomUses.push({
      carrier: sale.benefits.telecom.carrier,
      service: sale.benefits.telecom.service,
      at: state.time,
    })
  if (
    member &&
    sale.payments.reduce((sum, payment) => sum + (payment.method === 'starbucks-card' ? payment.amount : 0), 0) >= 3000
  )
    member.stars++
}

export function paySale(state: GameDraft, input: PaymentInput) {
  const sale = state.sale
  if (!sale || sale.paidAt !== null || sale.payments.some((payment) => payment.id === input.id)) return
  if (sale.payments.length >= 20) return say(state, feedback('service.pay-sale.1'), 'error')
  if (!orderMatchesRequest(state)) return say(state, feedback('service.pay-sale.2'), 'error')
  if (sale.acceptedAt === null && !foodOrderAvailable(state)) return say(state, feedback('service.pay-sale.3'), 'error')
  if (sale.benefits.freeExtra && input.method !== 'starbucks-card')
    return say(state, feedback('service.pay-sale.4'), 'error')
  const benefitError = benefitsError(state, sale, sale.benefits)
  if (benefitError) return say(state, feedback('service.leaving.1', String(benefitError)), 'error')
  if (input.method === 'starbucks-card' && cardOwner(state, input.cardId ?? '')?.member.id !== state.customer?.memberId)
    return say(state, feedback('service.pay-sale.5'), 'error')
  const remaining = saleTotal(sale) - salePaid(sale)
  const error = paymentError(state, input, remaining)
  if (error) return say(state, feedback('service.leaving.1', String(error)), 'error')
  const payment: Payment = { ...input, amount: Math.min(remaining, input.tendered) }
  if (input.method === 'starbucks-card' && input.cardId && sale.benefits.memberId === null)
    sale.benefits.memberId = cardOwner(state, input.cardId)?.member.id ?? null
  sale.benefitsCheckedAt ??= state.time
  debitCard(state, payment)
  sale.payments.push(payment)
  completeSale(state)
}

export function settleCredit(state: GameDraft, transactionId: string, input: PaymentInput) {
  const transaction = state.transactions.find((transaction) => transaction.id === transactionId)
  if (!transaction || transaction.settlements.some((payment) => payment.id === input.id)) return
  if (transaction.settlements.length >= 100) return say(state, feedback('service.settle-credit.1'), 'error')
  if (input.method === 'credit') return say(state, feedback('service.settle-credit.2'), 'error')
  const remaining = outstandingCredit(transaction)
  const error = paymentError(state, input, remaining)
  if (error) return say(state, feedback('service.leaving.1', String(error)), 'error')
  const payment: Payment = { ...input, amount: Math.min(remaining, input.tendered) }
  debitCard(state, payment)
  transaction.settlements.push({ ...payment, at: state.time })
  state.cash += payment.amount
  state.totals.creditCollected += payment.amount
  say(
    state,
    feedback('service.settle-credit.3', String(money(payment.amount)), String(money(outstandingCredit(transaction)))),
    'success',
  )
}
