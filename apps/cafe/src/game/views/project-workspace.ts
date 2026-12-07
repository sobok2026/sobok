import { INGREDIENTS } from '../../content/ingredients'
import { recipeCup } from '../../content/recipes'
import { STATIONS, type StationId } from '../../content/stations'
import { packagingNames } from '../../features/service/checkout-model'
import { currentTicket } from '../../features/service/orders'
import { batchDate, formatQuantity, money } from '../../shared/format'
import { COLD_BREW_COST, COLD_BREW_HOURS } from '../equipment/cold-brew/rules'
import { DRIP_BEANS, dripBeanIds, dripStation, dripTemperatures } from '../equipment/drip-coffee/rules'
import { GRIND_SETTINGS, GRINDER_HOPPER_POUNDS, grindSettingSchema } from '../equipment/grinder/rules'
import { ICE, iceKilograms } from '../equipment/ice/rules'
import { FOODS, foodProducts, SHOWCASE_CAPACITY } from '../food/catalog'
import { currentFood, foodDescription, foodQuantity } from '../food/rules'
import { craftingHandsBusy, cupHandsBusy } from '../hands'
import {
  DISHWASHER,
  dishwasherJob,
  rackCount,
  rackSlots,
  rackSpace,
  WASH_NAMES,
  washItems,
  washQueue,
  washStock,
} from '../housekeeping/washing/rules'
import { BAR_BATCH_CAPACITY, barBatchCount, batchHome, batchName, isSealed } from '../inventory/batches'
import {
  CUP_NAMES,
  CUP_SUPPLY,
  cleanCupCount,
  cupBody,
  cupKinds,
  cupLabel,
  cupRow,
  cupService,
  cupTemperature,
  disposableCupKinds,
} from '../inventory/cups'
import { available } from '../inventory/inventory'
import { labelText } from '../inventory/labels'
import { inventorySummary } from '../inventory/summary'
import { SUPPLIES, SUPPLY_CAPACITY, SUPPLY_PACK, SUPPLY_PRICE, supplyIds } from '../inventory/supplies'
import { type Action, actionView, type PanelRowView, type WorkspaceView } from '../player-api'
import { PREPARATIONS, preparationForMaterial, preparationStation } from '../production/preparation/rules'
import type { GameState } from '../state'
import type { ActiveInput } from '../work-context'
import { cupRestockAction } from './help/inventory'
import { projectOrder } from './project-order'
import { emptyWork, projectDrip, projectLabel, projectPreparation } from './project-work'

const a = actionView
const loss = (command: Action, label: string) => a(command, label, { activation: 'hold' })

function row(id: string, name: string, options: Partial<PanelRowView> = {}): PanelRowView {
  return {
    id,
    name,
    note: null,
    status: null,
    tone: 'neutral',
    actions: [],
    label: null,
    reference: null,
    category: 'main',
    relevant: true,
    ...options,
  }
}

function panel(state: GameState, id: StationId, kind: WorkspaceView['kind']): WorkspaceView {
  return {
    id,
    title: STATIONS[id].name,
    kind,
    order: projectOrder(state),
    note: null,
    primary: null,
    choices: [],
    rows: [],
    cups: [],
    cards: [],
    tabs: [],
    search: null,
    empty: '지금 처리할 일이 없어요.',
    reference: { kind: 'equipment', station: id },
  }
}

function cupsPanel(state: GameState): WorkspaceView {
  const view = panel(state, 'cups', 'cups')
  const ticket = currentTicket(state)
  const picking = !!ticket && !state.cup

  if (picking && ticket.options.personalCup) {
    view.note = '손님이 맡긴 개인컵에 준비하세요.'
    view.primary = a({ type: 'take-cup', kind: recipeCup(ticket.recipe, ticket.size, ticket.service) }, '개인컵 받기')
    return view
  }

  view.cups = cupKinds.map((kind) => {
    const count = cleanCupCount(state, kind)

    return {
      id: kind,
      name: CUP_NAMES[kind],
      label: cupLabel(kind),
      row: cupRow(kind),
      body: cupBody(kind),
      temperature: cupTemperature(kind),
      service: cupService(kind),
      count: picking && count > 0 ? null : count,
      empty: count === 0,
      action: picking && count > 0 ? a({ type: 'take-cup', kind }, CUP_NAMES[kind]) : null,
      emptyHelp: count === 0 ? cupRestockAction(state, kind) : null,
    }
  })
  return view
}

function storagePanel(state: GameState, place: 'stock' | 'fridge'): WorkspaceView {
  const view = panel(state, place, 'inventory')
  view.search = '재료·용기 찾기'
  view.empty = '현재 주문에 필요한 재료나 정리할 재료가 없어요. 이름으로 다른 재료를 찾을 수 있어요.'
  view.tabs = [{ id: 'materials', label: '재료' }]
  const summary = inventorySummary(state)

  for (const item of summary) {
    const here = item.batches.filter((batch) => batchHome(batch) === place)

    for (const batch of here) {
      const expired = batch.expiresAt !== null && batch.expiresAt <= state.time
      const sealed = isSealed(batch)
      const ready = !expired && !sealed && batch.labelled
      const entry = row(batch.id, batchName(batch), {
        category: 'materials',
        relevant: item.needed > 0 || expired || (!sealed && !batch.labelled),
        note: `${formatQuantity(batch.amount, item.definition.unit)} · 바 ${formatQuantity(item.amount, item.definition.unit)}`,
        status: sealed ? '미개봉' : labelText(batch),
        tone: expired ? 'error' : 'neutral',
        reference: { kind: 'storage', batchId: batch.id },
      })

      if (expired) {
        entry.status = '기한 지남'
        entry.actions.push(loss({ type: 'discard-batch', id: batch.id, station: place }, '재료 폐기'))
      } else if (sealed) entry.actions.push(a({ type: 'open-batch', id: batch.id }, '원팩 개봉'))
      else if (!batch.labelled) {
        entry.status = '라벨 필요'
        entry.tone = 'attention'
        entry.label = projectLabel(batch, place)
      } else if (ready) entry.actions.push(a({ type: 'take-batch', id: batch.id, station: place }, '용기 집기'))

      view.rows.push(entry)
    }

    if (place === 'stock' && !item.definition.prepared) {
      const totalAvailable = item.amount + item.reserve + item.pending + item.unopened
      const reason = firstReason(
        [!!(item.sealed.length >= 3), '미개봉 원팩을 사용한 뒤 입고할 수 있어요.'],
        [!!(state.cash < item.definition.price), '운영비가 부족해요.'],
      )
      view.rows.push(
        row(`buy:${item.id}`, `${item.definition.name} 원팩 입고`, {
          category: 'materials',
          relevant: item.shortage > 0.0001 && totalAvailable + 0.0001 < item.needed,
          reference: { kind: 'ingredient', ingredientId: item.id },
          note: `${formatQuantity(item.definition.pack, item.definition.unit)} · ${money(item.definition.price)}`,
          actions: [a({ type: 'buy', ingredient: item.id }, '입고', { unavailable: reason })],
        }),
      )
    }
  }

  if (place === 'stock') {
    view.tabs.push({ id: 'cups', label: '컵' }, { id: 'supplies', label: '소모품' })

    for (const kind of disposableCupKinds) {
      const stock = state.disposableCups[kind]
      const amount = Math.min(CUP_SUPPLY.refill, stock.reserve, CUP_SUPPLY.barCapacity - stock.bar)
      view.rows.push(
        row(`cups:${kind}`, CUP_NAMES[kind], {
          category: 'cups',
          note: `진열 ${stock.bar}개 · 후방 ${stock.reserve}개`,
          tone: stock.bar === 0 ? 'attention' : 'neutral',
          actions: [
            a({ type: 'take-cups', kind }, `${Math.max(0, amount)}개 집기`, {
              unavailable: amount <= 0 ? '보충할 재고가 없거나 진열대가 가득 찼어요.' : null,
            }),
            a({ type: 'buy-cups', kind }, `${CUP_SUPPLY.pack}개 입고 · ${money(CUP_SUPPLY.price)}`, {
              unavailable: firstReason(
                [!!(state.cash < CUP_SUPPLY.price), '운영비가 부족해요.'],
                [!!(stock.reserve >= CUP_SUPPLY.reserveLimit), '후방 재고가 충분해요.'],
              ),
            }),
          ],
        }),
      )
    }

    for (const id of supplyIds) {
      const stock = state.supplies[id],
        definition = SUPPLIES[id]
      view.rows.push(
        row(`supply:${id}`, definition.name, {
          category: 'supplies',
          note: `진열 ${stock.bar}/${SUPPLY_CAPACITY}${definition.unit} · 후방 ${stock.stock}${definition.unit}`,
          tone: stock.bar <= 5 ? 'attention' : 'neutral',
          actions: [
            a({ type: 'take-supply', supply: id }, '보충품 집기', {
              unavailable: firstReason(
                [!!(stock.bar >= SUPPLY_CAPACITY), '진열대가 가득 찼어요.'],
                [!!(stock.stock <= 0), '후방 재고가 없어요.'],
              ),
            }),
            a({ type: 'buy-supply', supply: id }, `${SUPPLY_PACK}${definition.unit} 입고 · ${money(SUPPLY_PRICE)}`, {
              unavailable: state.cash < SUPPLY_PRICE ? '운영비가 부족해요.' : null,
            }),
          ],
        }),
      )
    }
  } else {
    view.tabs.push({ id: 'food', label: '푸드' })
    view.rows.push(...foodRows(state, 'stock').map((entry) => ({ ...entry, category: 'food' })))
  }

  return view
}

function shelfPanel(state: GameState, place: 'shelf' | 'bar-fridge'): WorkspaceView {
  const view = panel(state, place, 'inventory')
  view.note = `바 사용 재료 · 품목당 용기 ${BAR_BATCH_CAPACITY}개까지`
  view.empty = '백룸에서 개봉·라벨을 마친 재료를 운반해 보충하세요.'
  view.rows = state.batches
    .filter((batch) => batch.amount > 0 && batchHome(batch) === place)
    .map((batch) => {
      const expired = batch.expiresAt !== null && batch.expiresAt <= state.time

      return row(batch.id, batchName(batch), {
        note: `${formatQuantity(batch.amount, INGREDIENTS[batch.ingredient].unit)} · 용기 ${barBatchCount(state, batch.ingredient)}/${BAR_BATCH_CAPACITY}개`,
        status: expired ? '기한 지남' : labelText(batch),
        tone: expired ? 'error' : 'neutral',
        reference: { kind: 'storage', batchId: batch.id },
        actions: [
          expired
            ? loss({ type: 'discard-batch', id: batch.id, station: place }, '재료 폐기')
            : a({ type: 'take-batch', id: batch.id, station: place }, '용기 집기'),
        ],
      })
    })
  return view
}

function preparationPanel(state: GameState): WorkspaceView {
  const view = panel(state, 'prep', 'preparation')
  const needed = new Set(
    inventorySummary(state)
      .filter((item) => item.needed > 0)
      .map((item) => item.id),
  )
  const reason = firstReason(
    [!!state.preparation, '진행 중인 배합을 먼저 마무리하세요.'],
    [!!cupHandsBusy(state.cup), '들고 있는 컵과 도구를 내려놓으세요.'],
  )
  view.note = reason
  view.search = '부재료 제조법 찾기'
  view.empty = '이 주문에 필요한 배합이 없어요. 이름으로 준비할 배합을 찾으세요.'
  view.rows = Object.values(PREPARATIONS)
    .filter((item) => item.steps[0]?.station !== 'grinder')
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
    .map((item) =>
      row(item.id, item.name, {
        relevant: needed.has(item.output.materialId),
        note: `바 ${formatQuantity(available(state, item.output.materialId), INGREDIENTS[item.output.materialId].unit)}`,
        reference: { kind: 'recipe', recipeId: item.recipeId, variantId: item.variantId },
        actions: [a({ type: 'start-preparation', recipe: item.id }, '만들기', { unavailable: reason })],
      }),
    )
  return view
}

function coldStart(state: GameState): WorkspaceView {
  const view = panel(state, 'cold-prep', 'equipment')
  view.note = `추출 ${COLD_BREW_HOURS}시간 · 준비를 중단하면 원두와 준비비가 소모돼요.`
  view.primary = a({ type: 'start-cold-brew' }, `추출 준비 · ${money(COLD_BREW_COST)}`, {
    unavailable: state.cash < COLD_BREW_COST ? '운영비가 부족해요.' : null,
  })
  return view
}

function washingPanel(state: GameState, place: 'wash' | 'drying'): WorkspaceView {
  const view = panel(state, place, 'equipment')
  view.note =
    place === 'drying' ? '씻은 용기를 집어 바에 정리하세요.' : '손세척할 용기를 고르거나 씻은 용기를 집으세요.'
  view.empty = '처리할 용기가 없어요.'
  view.rows = washQueue(state, null)
    .filter((entry) => place !== 'drying' || entry.washed > 0)
    .map((entry) =>
      row(entry.group, entry.name, {
        note: `세척 대기 ${entry.dirty}개 · 씻은 용기 ${entry.washed}개`,
        actions: [
          ...(entry.washedItem ? [a({ type: 'take-washed', item: entry.washedItem }, '씻은 용기 집기')] : []),
          ...(place === 'wash' && entry.dirtyItem ? [a({ type: 'wash', item: entry.dirtyItem }, '손세척 시작')] : []),
        ],
      }),
    )
  return view
}

function dishwasherPanel(state: GameState): WorkspaceView {
  const view = panel(state, 'dishwasher', 'equipment'),
    machine = state.dishwasher
  const job = dishwasherJob(state),
    count = rackCount(machine.rack),
    space = rackSpace(machine.rack)
  view.note = '용기를 랙에 담고 후드를 내리면 운전해요. 중간에 올리면 멈춰요.'
  if (job) view.note = `세척 중 · ${Math.max(0, Math.ceil(job.endsAt - state.time))}초 남음 · 다른 업무를 할 수 있어요.`
  if (machine.clean) view.note = '세척 완료 · 후드를 올리고 랙을 건조대에 꺼내세요.'

  if (machine.clean && machine.hoodOpen) view.primary = a({ type: 'dishwasher-unload' }, '건조대에 꺼내기')
  else view.primary = a({ type: 'dishwasher-hood' }, machine.hoodOpen ? '후드 내리고 운전' : '후드 올리기')

  view.rows.push(
    row('rack', machine.hoodOpen ? '후드 열림' : '후드 닫힘', {
      note: `용기 ${count}개 · 사용 ${space}/${DISHWASHER.capacity}칸`,
      actions: [
        ...(machine.clean && machine.hoodOpen ? [a({ type: 'dishwasher-hood' }, '후드 내리기')] : []),
        ...(!machine.clean && count > 0
          ? [
              a({ type: 'dishwasher-unload' }, '회수대로 되돌리기', {
                unavailable: firstReason(
                  [!!job, '운전 중에는 꺼낼 수 없어요.'],
                  [!machine.hoodOpen, '후드를 먼저 올리세요.'],
                ),
              }),
            ]
          : []),
      ],
    }),
  )

  for (const item of washItems) {
    const stock = washStock(state, item)
    if (!stock.dirty && !machine.rack[item]) continue
    const reason = firstReason(
      [!!job, '세척 운전 중이에요.'],
      [!machine.hoodOpen, '후드를 먼저 올리세요.'],
      [!!machine.clean, '세척한 랙을 먼저 꺼내세요.'],
      [!stock.dirty, '세척 대기 용기가 없어요.'],
      [!!(space + rackSlots(item) > DISHWASHER.capacity), '랙의 빈자리가 부족해요.'],
    )
    view.rows.push(
      row(item, WASH_NAMES[item], {
        note: `세척 대기 ${stock.dirty}개 · 랙 ${machine.rack[item] ?? 0}개`,
        actions: [a({ type: 'dishwasher-load', item }, '랙에 담기', { unavailable: reason })],
      }),
    )
  }

  return view
}

function icePanel(state: GameState, place: 'ice' | 'ice-machine'): WorkspaceView {
  const view = panel(state, place, 'equipment'),
    ice = state.ice
  const bar = place === 'ice'
  view.note = bar ? '제빙기에서 얼음통에 담아 운반한 뒤 보충하세요.' : '저장고가 가득 차면 자동으로 생산을 멈춰요.'

  if (bar && ice.bucketHeld && ice.bucket > 0) view.primary = a({ type: 'ice-fill' }, '얼음 보충')
  else if (!bar && !ice.bucketHeld)
    view.primary = a({ type: 'ice-take' }, '얼음통에 담아 들기', {
      unavailable: ice.stored <= 0 ? '꺼낼 얼음이 없어요. 생산을 기다리세요.' : null,
    })
  else if (!bar && ice.bucketHeld && ice.bucket === 0) view.primary = a({ type: 'ice-return' }, '빈 얼음통 걸기')

  view.rows.push(
    row('stored', '제빙기 저장고', { note: `${iceKilograms(ice.stored)} / ${iceKilograms(ICE.capacity)}` }),
    row('bar', '바 아이스 빈', { note: `${iceKilograms(ice.bar)} / ${iceKilograms(ICE.barCapacity)}` }),
  )
  if (ice.bucketHeld)
    view.rows.push(
      row('bucket', '운반 중인 얼음', {
        note: iceKilograms(ice.bucket),
        actions: !bar && ice.bucket > 0 ? [loss({ type: 'ice-return' }, '남은 얼음 비우고 통 걸기')] : [],
      }),
    )

  if (!bar) {
    const remaining =
      ice.cycleStartedAt === null ? 0 : Math.max(0, ICE.cycleSeconds - (state.time - ice.cycleStartedAt))
    view.rows.push(
      row('production', ice.enabled ? '자동 제빙 켜짐' : '자동 제빙 꺼짐', {
        note: ice.enabled && ice.stored < ICE.capacity ? `얼음 생산까지 ${Math.ceil(remaining / 60)}분` : null,
        actions: [
          a({ type: 'ice-toggle' }, ice.enabled ? '제빙 끄기' : '자동 제빙 켜기', {
            unavailable: ice.bucketHeld ? '얼음통을 돌려놓은 뒤 전원을 바꿀 수 있어요.' : null,
          }),
        ],
      }),
    )
  }

  return view
}

function foodRows(state: GameState, place: 'stock' | 'showcase'): PanelRowView[] {
  const line = currentFood(state),
    used = state.foodBatches
      .filter((batch) => batch.location === 'showcase')
      .reduce((sum, batch) => sum + batch.quantity, 0)
  const rows = state.foodBatches
    .filter((batch) => batch.location === place && batch.quantity > 0)
    .map((batch) => {
      const expired = batch.expiresAt <= state.time
      const entry = row(batch.id, FOODS[batch.productId].name, {
        note: `${batch.quantity}개 · 기한 ${batchDate(batch.expiresAt, true)}`,
        status: expired ? '기한 지남' : null,
        tone: expired ? 'error' : 'neutral',
      })

      if (place === 'stock')
        entry.actions.push(
          a(
            { type: 'food-display', batchId: batch.id, quantity: Math.min(batch.quantity, SHOWCASE_CAPACITY - used) },
            '쇼케이스에 진열',
            {
              unavailable: firstReason(
                [!!expired, '기한이 지났어요.'],
                [!!(used >= SHOWCASE_CAPACITY), '쇼케이스가 가득 찼어요.'],
              ),
            },
          ),
        )
      else {
        entry.actions.push(
          a({ type: 'food-pick', batchId: batch.id }, '주문 푸드 집기', {
            unavailable: firstReason(
              [!!expired, '기한이 지났어요.'],
              [!!state.foodWork, '들고 있는 푸드를 먼저 준비하세요.'],
              [!!(line?.productId !== batch.productId), '현재 준비할 주문의 푸드가 아니에요.'],
            ),
          }),
        )
        entry.actions.push(
          a({ type: 'food-return', batchId: batch.id, quantity: batch.quantity }, '냉장고로 이동', {
            unavailable: expired ? '기한이 지났어요.' : null,
          }),
        )
      }

      entry.actions.push(
        loss({ type: 'food-discard', batchId: batch.id, quantity: batch.quantity }, `${batch.quantity}개 폐기`),
      )
      return entry
    })
  if (place === 'stock')
    for (const product of foodProducts)
      rows.push(
        row(`buy-food:${product.id}`, `${product.name} 입고`, {
          note: `${product.purchaseQuantity}개 · ${money(product.purchasePrice)} · 사용 가능 ${foodQuantity(state, product.id)}개`,
          actions: [
            a({ type: 'food-buy', productId: product.id }, '입고', {
              unavailable: state.cash < product.purchasePrice ? '운영비가 부족해요.' : null,
            }),
          ],
        }),
      )
  return rows
}

function foodPanel(state: GameState, place: 'food-case' | 'food-oven' | 'pickup'): WorkspaceView {
  const view = panel(state, place, 'food'),
    food = state.foodWork,
    line = currentFood(state)

  if (place === 'food-case') {
    view.note = `진열 한도 ${SHOWCASE_CAPACITY}개 · 백룸 냉장고에서 보충하세요.`
    view.rows = foodRows(state, 'showcase')
    view.empty = '진열된 푸드가 없어요. 백룸 냉장고에서 보충하세요.'
    return view
  }

  if (!food || !line) {
    view.note = '쇼케이스에서 주문한 푸드를 먼저 집으세요.'
    return view
  }

  const card = emptyWork(`${food.lineId}:${food.stage}:${food.location}`, foodDescription(line), {
    kind: 'equipment',
    station: place,
  })

  if (food.expiresAt <= state.time)
    card.issue = {
      id: `expired:${food.lineId}`,
      reason: '사용 기한이 지났어요',
      fix: '폐기하고 새 푸드를 준비하세요.',
      fault: true,
    }
  else if (food.location === 'hand')
    card.primary = a({ type: 'food-move', location: place }, place === 'food-oven' ? '오븐에 넣기' : '픽업대에 놓기')
  else if (food.stage === 'heating')
    card.reading = `가열 중 · ${Math.max(0, Math.ceil((food.heatingEndsAt ?? state.time) - state.time))}초 남음`
  else if (place === 'food-oven' && food.stage === 'picked' && line.warmed)
    card.primary = a({ type: 'food-heat' }, '가열 시작')
  else if (food.location === place && (place === 'food-oven' || (line.warmed && food.stage === 'picked')))
    card.primary = a({ type: 'food-move', location: 'hand' }, '푸드 집기')
  else if (place === 'pickup' && food.stage === 'packed')
    card.primary = a({ type: 'food-serve' }, '손님에게 전달', {
      unavailable: state.customer?.stage !== 'pickup' ? '손님이 픽업대에 도착하면 전달할 수 있어요.' : null,
    })
  else if (place === 'pickup' && (!line.warmed || food.stage === 'heated')) {
    card.note = `주문한 포장 · ${packagingNames[line.options.packaging]}`
    card.choices = [
      {
        id: 'packaging',
        label: '제공 방식',
        selected: null,
        locked: false,
        options: (Object.entries(packagingNames) as Array<[keyof typeof packagingNames, string]>).map(
          ([packaging, name]) => ({
            value: packaging,
            label: packaging === 'none' && line.service === 'dine-in' ? '접시에 준비' : name,
            action: a({ type: 'food-pack', packaging }, name),
          }),
        ),
      },
    ]
  }

  if (food.location === place && food.stage !== 'heating' && card.primary?.command.type !== 'food-move')
    card.secondary.push(a({ type: 'food-move', location: 'hand' }, '푸드 집기'))
  card.secondary.push(loss({ type: 'food-discard-work' }, '준비 중인 푸드 폐기'))
  view.cards.push(card)
  return view
}

function grinderPanel(state: GameState, input: ActiveInput): WorkspaceView {
  const view = panel(state, 'grinder', 'equipment')
  const held = craftingHandsBusy(state) || !!state.coldBrew?.tool || dripTemperatures.some((id) => state.drip[id]?.tool)
  view.choices = [
    {
      id: 'grind',
      label: '분쇄도 다이얼',
      selected: state.grindSetting,
      locked: held,
      options: grindSettingSchema.options.map((setting) => ({
        value: setting,
        label: GRIND_SETTINGS[setting],
        action: a({ type: 'grinder-setting', setting }, GRIND_SETTINGS[setting]),
      })),
    },
  ]
  view.note = '제조 기준에서 분쇄도를 확인하고 선택하세요.'

  for (const temperature of dripTemperatures) {
    const brew = state.drip[temperature]
    if (brew && dripStation(brew) === 'grinder')
      view.cards.push(
        projectDrip(state, brew, temperature, 'grinder', input?.kind === 'drip' && input.temperature === temperature),
      )
  }

  const cold = state.coldBrew

  if (cold && ['grind', 'ground'].includes(cold.stage)) {
    const card = emptyWork(`${cold.id}:${cold.stage}`, '콜드 브루 원두 분쇄', {
      kind: 'equipment',
      station: 'cold-prep',
    })
    card.reading = `분쇄 ${cold.groundBeans}lb`
    card.note = `호퍼 용량 ${GRINDER_HOPPER_POUNDS}lb · 남은 원두를 나누어 분쇄하세요.`
    card.primary =
      cold.stage === 'ground'
        ? a({ type: 'cold-tool' }, '분쇄 원두 봉투 집기')
        : a({ type: 'cold-grind' }, '원두 넣고 분쇄')
    card.secondary = [loss({ type: 'discard-cold-brew' }, '준비 중단 · 원두와 준비비 소모')]
    view.cards.push(card)
  }

  if (state.preparation && preparationStation(state.preparation) === 'grinder')
    view.cards.push(projectPreparation(state, state.preparation, input?.kind === 'prep'))
  else {
    const chips = preparationForMaterial('espresso-chips')
    if (chips)
      view.rows.push(
        row(chips.id, '에스프레소 칩', {
          reference: { kind: 'recipe', recipeId: chips.recipeId, variantId: chips.variantId },
          actions: [
            a({ type: 'start-preparation', recipe: chips.id }, '제조 시작', {
              unavailable: state.preparation ? '진행 중인 배합을 마무리하세요.' : null,
            }),
          ],
        }),
      )
  }

  if (!view.cards.length) view.note = '드립은 URN, 콜드 브루는 추출대에서 배치를 먼저 준비하세요.'
  return view
}

function dripPanel(state: GameState, input: ActiveInput): WorkspaceView {
  const view = panel(state, 'urn', 'equipment')
  view.tabs = dripTemperatures.map((id) => ({ id, label: `${id.toUpperCase()} URN` }))
  view.search = '추출할 원두 찾기'

  for (const temperature of dripTemperatures) {
    const brew = state.drip[temperature]

    if (brew) {
      const card = projectDrip(
        state,
        brew,
        temperature,
        'urn',
        input?.kind === 'drip' && input.temperature === temperature,
      )
      card.group = temperature
      view.cards.push(card)
    } else
      for (const bean of dripBeanIds)
        view.rows.push(
          row(`${temperature}:${bean}`, DRIP_BEANS[bean], {
            category: temperature,
            note: state.cow[temperature] === bean ? '오늘의 원두(COW)' : null,
            actions: [a({ type: 'drip-prepare', temperature, bean }, '이 원두로 배치 준비')],
          }),
        )
  }

  return view
}

export function projectWorkspace(
  state: GameState,
  station: StationId | null,
  input: ActiveInput,
): WorkspaceView | null {
  switch (station) {
    case 'cups':
      return cupsPanel(state)
    case 'stock':
    case 'fridge':
      return storagePanel(state, station)
    case 'shelf':
    case 'bar-fridge':
      return shelfPanel(state, station)
    case 'prep':
      return preparationPanel(state)
    case 'cold-prep':
      return coldStart(state)
    case 'wash':
    case 'drying':
      return washingPanel(state, station)
    case 'dishwasher':
      return dishwasherPanel(state)
    case 'ice':
    case 'ice-machine':
      return icePanel(state, station)
    case 'food-case':
    case 'food-oven':
    case 'pickup':
      return foodPanel(state, station)
    case 'grinder':
      return grinderPanel(state, input)
    case 'urn':
      return dripPanel(state, input)
    default:
      return null
  }
}

function firstReason(...conditions: Array<[boolean, string]>): string | null {
  for (const [applies, reason] of conditions) {
    if (applies) return reason
  }

  return null
}
