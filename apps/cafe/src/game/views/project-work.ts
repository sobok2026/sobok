import { recipeCatalog } from '../../content/catalog'
import { INGREDIENTS } from '../../content/ingredients'
import { expiryAt } from '../../content/lifetime'
import { isCupSurface, STATIONS, type StationId } from '../../content/stations'
import { vesselProfile } from '../../content/stock-amounts'
import { feedbackText } from '../../experience/copy/feedback'
import { CUSTOMER_STATUS } from '../../features/service/customer'
import { batchDate, formatQuantity, josa } from '../../shared/format'
import { COLD_BREW_TOOL_NAMES, coldBrewStep } from '../equipment/cold-brew/rules'
import {
  DRIP,
  DRIP_BEANS,
  type DripTemperature,
  dripBeanIngredient,
  dripRemaining,
  dripStation,
} from '../equipment/drip-coffee/rules'
import { craftingHandsBusy, cupHandsBusy } from '../hands'
import { CLEANING_SECONDS, cupSurface } from '../housekeeping/cleaning/rules'
import { WASH_NAMES, WASH_STEPS, washDestination, washingHandsBusy } from '../housekeeping/washing/rules'
import { batchName, carriedBatch } from '../inventory/batches'
import { cupCount, isReusableCup } from '../inventory/cups'
import { available } from '../inventory/inventory'
import { labelFormat, labelText, momentText, startedText } from '../inventory/labels'
import {
  type Action,
  type ActionView,
  actionView,
  type ChoiceView,
  type GaugeView,
  type LabelView,
  type ReferenceTarget,
  type WorkCardView,
} from '../player-api'
import {
  craftingAt,
  cupRecipe,
  misplacedVessels,
  operationFor,
  stepVessels,
  vesselBusy,
  vesselName,
  vesselToPick,
} from '../production/drink/rules'
import { PREPARATIONS, preparationStation, preparationStep } from '../production/preparation/rules'
import { workReading, workTitle, workUseLabel } from '../production/presentation'
import { continuousWork } from '../production/runtime'
import type { ProductionState, WorkStep } from '../production/workflow'
import type { Batch, ColdBrew, DripBrew, GameState, Preparation, Washing } from '../state'
import type { ActiveInput } from '../work-context'

export function emptyWork(id: string, title: string, reference: ReferenceTarget = { kind: 'current' }): WorkCardView {
  return {
    id,
    title,
    reference,
    reading: null,
    note: null,
    issue: null,
    gauges: [],
    progress: null,
    choices: [],
    primary: null,
    secondary: [],
    label: null,
    active: false,
  }
}

function issue(card: WorkCardView, reason: string, fix: string, fault = false, id = card.id) {
  card.issue = { id, reason, fix, fault }
}

function actions(card: WorkCardView, primary: ActionView | null, ...secondary: Array<ActionView | null>) {
  card.primary = primary
  card.secondary = secondary.filter((item): item is ActionView => item !== null)
  return card
}

const key = (command: Action, label: string, shortcut: string, activation: ActionView['activation'] = 'press') =>
  actionView(command, label, { shortcut, activation })

const discard = (command: Action, label: string) => key(command, label, 'Q', 'hold')

function storageChoice(batch: Batch, station: StationId): ChoiceView | null {
  const lifetimes = INGREDIENTS[batch.ingredient].storageLifetimes
  if (!lifetimes) return null
  const storages = (['room', 'fridge'] as const).filter((storage) => !!lifetimes[storage])
  if (!storages.length) return null

  return {
    id: 'storage',
    label: '보관 방식',
    selected: batch.storage,
    locked: false,
    options: storages.map((storage) => ({
      value: storage,
      label: storage === 'room' ? '실온' : '냉장',
      action: actionView(
        { type: 'set-batch-storage', id: batch.id, station, storage },
        storage === 'room' ? '실온' : '냉장',
      ),
    })),
  }
}

export function projectLabel(batch: Batch, station: StationId): LabelView {
  const definition = INGREDIENTS[batch.ingredient]

  return {
    id: batch.id,
    station,
    name: batchName(batch),
    quantity: formatQuantity(batch.amount, definition.unit),
    startedAt: batch.openedAt ?? 0,
    startedLabel: definition.prepared ? '제조' : '개봉',
    startedText: startedText(batch.openedAt ?? 0),
    format: labelFormat(batch),
    inputsUntil: batch.ingredientExpiresAt === null ? null : momentText(batch.ingredientExpiresAt, 'time'),
    storage: batch.storage,
    storageChoices: storageChoice(batch, station),
  }
}

export function projectBatchWork(batch: Batch, time: number, station: StationId): WorkCardView {
  const card = emptyWork(batch.id, batch.labelled ? batchName(batch) : '라벨 쓰기', {
    kind: 'storage',
    batchId: batch.id,
  })
  card.reading = formatQuantity(batch.amount, INGREDIENTS[batch.ingredient].unit)

  if (batch.expiresAt !== null && batch.expiresAt <= time) {
    issue(card, '사용 기한이 지났어요', '이 배합을 폐기하고 다시 준비하세요.', true, `expired:${batch.id}`)
  } else if (!batch.labelled) {
    card.label = projectLabel(batch, station)
  } else {
    const storage = storageChoice(batch, station)
    if (storage) card.choices.push(storage)
    card.note = `라벨 ${labelText(batch)} · 보관 기준을 확인하고 알맞은 곳으로 운반하세요.`
    card.primary = key({ type: 'take-batch', id: batch.id, station }, '용기 집기', 'E')
  }

  card.secondary.push(discard({ type: 'discard-batch', id: batch.id, station }, '배합 폐기'))
  return card
}

export function projectGauge(session: ProductionState, step: WorkStep): GaugeView[] {
  const op = step.operation
  if (step.kind !== 'pour' || workReading(step, session.progress) !== null || !('into' in op)) return []
  const amount = 'amount' in op ? op.amount : undefined
  const profile = vesselProfile(
    recipeCatalog,
    op.into,
    step.stockContext,
    amount?.kind === 'mark' ? amount.label : undefined,
  )
  const height = profile.shape.heightMillimeters
  const fill = session.vessels[op.into]?.fill ?? 0
  const startFill = session.stepStart?.stepId === step.id ? session.stepStart.fills[op.into] : fill
  const ticks = profile.marks.map((mark) => ({ at: mark.fill, label: mark.label, minor: false }))
  const zoom = !!(profile.cup && amount && ['rim-gap', 'depth', 'depth-range'].includes(amount.kind))
  if (profile.cup && !zoom)
    for (const mm of [5, 10, 15, 20])
      ticks.push({ at: 1 - mm / height, label: mm % 10 === 0 ? `${mm}mm` : '', minor: true })
  const main: GaugeView = { label: zoom ? '전체 수위' : '수위', fill, startFill, ticks, overview: zoom }
  if (!zoom) return [main]

  return [
    main,
    {
      label: '테두리까지 간격 (mm)',
      fill,
      startFill,
      minimum: 1 - Math.min(30, height) / height,
      edgeLabels: ['', '테두리'],
      ticks: Array.from({ length: Math.min(30, Math.floor(height)) + 1 }, (_, mm) => ({
        at: 1 - mm / height,
        label: mm % 5 === 0 ? String(mm) : null,
        minor: mm % 5 !== 0,
      })),
    },
  ]
}

type ProductionCommands = {
  tool: Action
  use: Action
  confirm: Action
  choose: (key: string, value: string) => Action
  observe: (id: string, value: boolean) => Action
}

function productionCard(
  state: GameState,
  id: string,
  session: ProductionState,
  step: WorkStep,
  commands: ProductionCommands,
  active: boolean,
): WorkCardView {
  const card = emptyWork(`${id}:${step.id}`, workTitle(step))
  card.reading = workReading(step, session.progress)
  card.gauges = projectGauge(session, step)
  card.active = active

  if (session.fault) {
    issue(card, feedbackText(session.fault), '폐기한 뒤 새로 시작하세요.', true, session.fault.id)
    return card
  }

  if (step.kind === 'condition' && step.condition) {
    const property =
      step.condition.property === 'leftover-half-decaf-shots'
        ? '남은 1/2 디카페인 샷'
        : step.condition.property.replace(' 물성', '')
    card.title = `${property} 확인`

    if (step.condition.property === 'leftover-half-decaf-shots')
      card.note = `${property}이 ${step.condition.value}개인가요?`
    else if (step.condition.value === '묽음') card.note = `${josa(property, '이', '가')} 묽은가요?`
    else card.note = `${property}: ${step.condition.value}인가요?`

    card.choices = [
      {
        id: step.condition.id,
        label: card.note,
        selected: null,
        locked: false,
        options: [true, false].map((value) => ({
          value: String(value),
          label: value ? '해당해요' : '해당하지 않아요',
          action: actionView(commands.observe(step.condition!.id, value), value ? '해당해요' : '해당하지 않아요'),
        })),
      },
    ]
    return card
  }

  const started = session.progress > 1e-9
  const rightTool = session.tool === (step.tool?.id ?? null)
  const serving = step.operation.action === 'serve'
  card.choices = step.choices.map((choice) => ({
    id: choice.key,
    label: choice.label,
    selected: session.choices[choice.key] ?? null,
    locked: started,
    options: choice.options.map((option) => ({
      ...option,
      action: actionView(commands.choose(choice.key, option.value), option.label),
    })),
  }))
  const missing = Object.keys(step.inputRequirements ?? step.costs).find(
    (id) => available(state, id, undefined, step.stockArea, session.dripBean) <= 0,
  )

  if (step.requiresReusableTool && !session.reservedTool && !state.tools.clean)
    issue(card, '깨끗한 작업 용기가 필요해요', '백룸에서 세척한 용기를 집어 도구 선반에 놓으세요.')
  else if (missing && !started)
    issue(card, `${INGREDIENTS[missing]?.name ?? '재료'}가 없어요`, '도구를 놓고 재료를 준비하세요.')

  const tool =
    session.tool || step.tool
      ? key(
          commands.tool,
          session.tool ? `${session.tool === step.tool?.id ? step.tool.name : '도구'} 놓기` : `${step.tool!.name} 집기`,
          'G',
        )
      : null
  const use =
    rightTool && !serving && !card.issue
      ? key(commands.use, workUseLabel(step), 'Space', continuousWork(step) ? 'sustain' : 'press')
      : null
  const confirm =
    !active && !session.tool && (started || serving)
      ? key(commands.confirm, serving ? '제공 준비 마치기' : '계량 확인', 'F')
      : null
  if (confirm) return actions(card, confirm, tool, use)
  if (use) return actions(card, use, tool)
  return actions(card, tool)
}

export function projectPreparation(state: GameState, prep: Preparation, active: boolean): WorkCardView {
  const station = preparationStation(prep)
  const batch = state.batches.find((batch) => batch.id === prep.batchId)
  if (prep.stage === 'ready' && batch) return projectBatchWork(batch, state.time, station)
  const definition = PREPARATIONS[prep.recipe]
  const step = preparationStep(prep)
  const job = state.jobs.find((job) => job.preparationId === prep.id)
  let card = emptyWork(prep.id, definition.name, {
    kind: 'recipe',
    recipeId: definition.recipeId,
    variantId: definition.variantId,
  })

  if (job && !prep.fault) {
    card = jobCard(job, state.time)
  } else if (step) {
    card = productionCard(
      state,
      prep.id,
      prep,
      step,
      {
        tool: { type: 'prep-tool' },
        use: { type: 'prep-use' },
        confirm: { type: 'prep-confirm' },
        choose: (key, value) => ({ type: 'prep-choose', key, value }),
        observe: (id, value) => ({ type: 'prep-confirm', observation: { id, value } }),
      },
      active,
    )

    if (cupHandsBusy(state.cup)) {
      issue(card, '들고 있는 컵과 도구를 내려놓으세요', '작업대를 보고 내려놓은 뒤 돌아오세요.')
      card.primary = null
      card.secondary = []
    }
  } else issue(card, '작업 상태를 읽을 수 없어요', '이 배합을 정리하고 다시 시작하세요.', true)

  card.reference = { kind: 'recipe', recipeId: definition.recipeId, variantId: definition.variantId }
  card.secondary.push(discard({ type: 'discard-preparation' }, '배합 폐기'))
  return card
}

function jobCard(job: GameState['jobs'][number], time: number): WorkCardView {
  const remaining = Math.max(0, Math.ceil(job.endsAt - time))
  const card = emptyWork(`job:${job.id}`, `${job.label} 중`)
  card.reading = `${remaining}초 남음`
  card.note = '다른 업무를 이어가도 돼요. 완료하면 화면으로 알려드려요.'
  card.progress = {
    label: job.label,
    ratio: (time - job.startedAt) / Math.max(1, job.endsAt - job.startedAt),
    value: card.reading,
  }
  return card
}

function projectDrink(state: GameState, station: StationId, active: boolean): WorkCardView | null {
  const cup = state.cup
  if (!cup || !craftingAt(state, station)) return null
  const craft = cup.craft
  const step = operationFor(cup.recipe, craft)
  const job = state.jobs.find((job) => job.cupId === cup.id && job.station === station)
  const pick = vesselToPick(state, station)
  const pickAction = pick
    ? key(
        pick === cupRecipe(cup).vesselId
          ? { type: 'pick-cup', station }
          : { type: 'pick-vessel', station, vessel: pick },
        `${vesselName(cup, pick)} 집기`,
        'E',
      )
    : null
  const dispose = discard({ type: 'discard-cup' }, isReusableCup(craft.kind) ? '내용물 비우고 세척 대기로' : '컵 폐기')
  if (job && !craft.fault) return actions(jobCard(job, state.time), pickAction)

  if (!step) {
    const card = emptyWork(cup.id, state.customer?.stage === 'pickup' ? '전달 준비' : '제조 완료')
    if (state.customer?.stage !== 'pickup')
      card.note = state.customer ? `손님 · ${CUSTOMER_STATUS[state.customer.stage]}` : '응대할 손님이 없어요.'

    return actions(
      card,
      station === 'pickup' && state.customer?.stage === 'pickup'
        ? key({ type: 'serve' }, '음료 전달', 'F')
        : pickAction,
      station === 'pickup' && state.customer?.stage === 'pickup' ? pickAction : null,
      dispose,
    )
  }

  if (step.station !== station && !craft.fault)
    return actions(emptyWork(cup.id, `다음 · ${STATIONS[step.station].name}`), pickAction, dispose)
  const card = productionCard(
    state,
    cup.id,
    craft,
    step,
    {
      tool: { type: 'tool', station },
      use: { type: 'use-start', station },
      confirm: { type: 'confirm-craft', station },
      choose: (key, value) => ({ type: 'choose', station, key, value }),
      observe: (id, value) => ({ type: 'confirm-craft', station, observation: { id, value } }),
    },
    active,
  )

  if (!craft.fault) {
    const misplaced = misplacedVessels(cup, step)[0]
    const busy = stepVessels(step, cupRecipe(cup).vesselId).find((id) => vesselBusy(state, cup, id))

    if (!craft.sticker)
      issue(card, '주문 스티커를 먼저 붙여주세요', '컵을 들고 스티커 프린터에서 작업 버튼을 누르세요.')
    else if (misplaced)
      issue(
        card,
        `${josa(vesselName(cup, misplaced.id), '이', '가')} 여기에 없어요`,
        misplaced.place && misplaced.place !== 'hand'
          ? `${STATIONS[misplaced.place].name}에서 집어 와 놓으세요.`
          : '들고 있는 용기를 내려놓으세요.',
      )
    else if (busy) issue(card, `${vesselName(cup, busy)} 작동 중`, '끝나면 이어서 할 수 있어요.')

    if (!craft.sticker || misplaced || busy) {
      card.primary = pickAction
      card.secondary = []
    } else if (pickAction && !craft.tool && craft.progress <= 1e-9) card.secondary.push(pickAction)
  }

  card.secondary.push(dispose)
  return card
}

function projectCold(state: GameState, brew: ColdBrew, active: boolean): WorkCardView {
  const step = coldBrewStep(brew)
  const batch = state.batches.find((batch) => batch.id === brew.batchId)
  if (brew.stage === 'ready' && batch) return projectBatchWork(batch, state.time, 'cold-prep')
  const card = emptyWork(`${brew.id}:${brew.stage}:${brew.step}`, step.label, {
    kind: 'equipment',
    station: 'cold-prep',
  })
  const cancel = discard({ type: 'discard-cold-brew' }, '준비 중단 · 원두와 준비비 소모')

  if (brew.fault) {
    card.reading = formatQuantity(brew.progress, step.unit)
    issue(card, feedbackText(brew.fault), '이 배합을 폐기하고 다시 준비하세요.', true, brew.fault.id)
  } else if (brew.stage === 'grind' || brew.stage === 'ground') {
    card.title = '콜드 브루 원두 분쇄'
    card.note = '분쇄 기준을 확인하고 BUNN G3에서 원두를 준비하세요. 봉투를 집어 추출대로 가져오세요.'
  } else if (brew.stage === 'extracting') {
    const job = state.jobs.find((job) => job.kind === 'cold-brew' && job.preparationId === brew.id)

    if (job) {
      card.id = `job:${job.id}`
      const minutes = Math.max(0, Math.ceil((job.endsAt - state.time) / 60))
      card.title = '콜드 브루 추출 중'
      card.reading = `${Math.floor(minutes / 60)}시간 ${minutes % 60}분 남음`
      card.note = '다른 업무를 하거나 마감해도 돼요. 다음 날에도 추출이 이어져요.'
      card.progress = {
        label: '추출 진행',
        ratio: (state.time - job.startedAt) / (job.endsAt - job.startedAt),
        value: card.reading,
      }
    }
  } else if (brew.stage === 'finished') {
    card.id = `ready:${brew.id}`
    card.title = '추출 완료'
    card.note = `완료 ${batchDate(brew.completedAt)}`

    if (brew.completedAt !== null && expiryAt(brew.completedAt, INGREDIENTS['cold-brew'].lifetime) <= state.time)
      issue(card, '사용 기한이 지났어요', '추출액을 폐기하고 다시 준비하세요.', true)
    else if (craftingHandsBusy(state))
      issue(card, '들고 있는 컵과 도구를 내려놓으세요', '손을 비운 뒤 추출액을 회수하세요.')
    else card.primary = key({ type: 'collect-cold-brew' }, '용기에 회수', 'E')
  } else {
    const holding = brew.tool === step.tool
    card.reading = brew.step < 2 ? formatQuantity(brew.progress, step.unit) : null
    const tool =
      step.tool || brew.tool
        ? key(
            { type: 'cold-tool' },
            brew.tool ? `${COLD_BREW_TOOL_NAMES[brew.tool]} 놓기` : `${COLD_BREW_TOOL_NAMES[step.tool!]} 집기`,
            'G',
          )
        : null
    const use = holding
      ? key(
          { type: 'cold-use' },
          brew.step < 2 ? `누르고 ${brew.step === 0 ? '원두 담기' : '물 붓기'}` : '추출 시작',
          'Space',
          brew.step < 2 ? 'sustain' : 'press',
        )
      : null
    const confirm =
      brew.step < 2 && brew.progress > 0 && !brew.tool ? key({ type: 'cold-confirm' }, '계량 확인', 'F') : null

    if (craftingHandsBusy(state)) issue(card, '컵과 다른 도구를 내려놓으세요', '손을 비운 뒤 추출 준비를 이어가세요.')
    else if (confirm) actions(card, confirm, tool)
    else if (use) actions(card, use, tool)
    else actions(card, tool)
  }

  card.active = active
  card.secondary.push(cancel)
  return card
}

function projectWashing(state: GameState, washing: Washing, target: StationId): WorkCardView {
  const name = WASH_NAMES[washing.item]
  const card = emptyWork(`${washing.id}:${washing.stage}`, `${name} 세척`, { kind: 'equipment', station: 'wash' })
  const destination = washDestination(washing.item)

  if (washing.stage === 'carrying') {
    card.title = target === destination ? `씻은 ${name} 정리` : `다음 · ${STATIONS[destination].name}`

    return actions(
      card,
      key(
        target === destination ? { type: 'store-washed', station: destination } : { type: 'leave-wash' },
        target === destination ? '제자리에 놓기' : '세척대에 다시 놓기',
        'E',
      ),
    )
  }

  if (washing.stage === 'ready') {
    card.title = '세척 완료'

    if (craftingHandsBusy(state))
      issue(card, '들고 있는 컵과 도구를 내려놓으세요', '손을 비우면 씻은 용기를 집을 수 있어요.')
    else card.primary = key({ type: 'take-washed', item: washing.item }, `${name} 집기`, 'E')

    return card
  }

  const step = WASH_STEPS[washing.stage]
  const ratio = washing.progress / step.seconds
  card.title = `${name} ${step.label}`
  card.reading = `${Math.floor(Math.min(1, ratio) * 100)}%`
  card.progress = { label: card.title, ratio, value: card.reading }
  const tool =
    washing.stage === 'scrub'
      ? key({ type: 'wash-tool' }, washing.spongeHeld ? '스펀지 놓기' : '스펀지 집기', 'G')
      : null
  const use =
    washing.stage === 'rinse' || washing.spongeHeld
      ? key({ type: 'wash-use' }, washing.stage === 'rinse' ? '누르고 헹구기' : '누르고 문지르기', 'Space', 'sustain')
      : null
  const confirm =
    ratio >= 1 && !washing.spongeHeld
      ? key({ type: 'wash-confirm' }, washing.stage === 'scrub' ? '헹구기 시작' : '세척 마치기', 'F')
      : null

  if (craftingHandsBusy(state)) issue(card, '들고 있는 컵과 도구를 내려놓으세요', '손을 비운 뒤 세척을 이어가세요.')
  else if (confirm) actions(card, confirm)
  else if (ratio >= 1 || !use) actions(card, tool)
  else actions(card, use, tool)

  card.secondary.push(discard({ type: 'leave-wash' }, '세척 취소 · 진행량 초기화'))
  return card
}

function projectCleaning(state: GameState, target: StationId): WorkCardView | null {
  const cleaning = state.cleaning
  if (!cleaning || (target !== cleaning.station && !(target === 'wash' && cupCount(cleaning.heldCups)))) return null
  const card = emptyWork(`${cleaning.id}:${cleaning.stage}`, '청소·정리', {
    kind: 'equipment',
    station: cleaning.station,
  })
  const held = cupCount(cleaning.heldCups)
  const surface = isCupSurface(cleaning.station) ? cupSurface(state, cleaning.station) : null
  const cups = cupCount(surface?.cups)

  if (held) {
    card.title = `사용한 컵 ${held}개`

    if (target === 'wash') card.primary = key({ type: 'drop-used-cups' }, '세척대에 내려놓기', 'E')
    else {
      card.note = '백룸 세척대에 내려놓으세요.'
      if (cups) card.primary = key({ type: 'collect-cup' }, `남은 컵 집기 · ${cups}개`, 'E')
    }

    return card
  }

  const occupied = !!(
    state.cupDelivery ||
    state.supplyDelivery ||
    craftingHandsBusy(state) ||
    washingHandsBusy(state.washing)
  )

  if (occupied) {
    issue(card, '들고 있는 물건을 내려놓으세요', '손을 비운 뒤 정리하세요.')
    return card
  }

  if (cleaning.stage === 'collect') {
    card.title = '컵 회수'
    card.reading = `${cups}개`
    card.primary = key({ type: 'collect-cup' }, '사용한 컵 집기', 'E')
  } else {
    const ratio = cleaning.progress / CLEANING_SECONDS[cleaning.stage]
    card.title = cleaning.stage === 'bag' ? '쓰레기 모아 봉투 묶기' : '천으로 닦기'
    card.reading = `${Math.floor(Math.min(1, ratio) * 100)}%`
    card.progress = { label: card.title, ratio, value: card.reading }
    const tool =
      cleaning.stage === 'wipe'
        ? key({ type: 'clean-tool' }, cleaning.clothHeld ? '천 놓기' : '청소용 천 집기', 'G')
        : null
    const use =
      cleaning.stage === 'bag' || cleaning.clothHeld
        ? key({ type: 'clean-use' }, cleaning.stage === 'bag' ? '누르고 묶기' : '누르고 닦기', 'Space', 'sustain')
        : null
    const confirm =
      ratio >= 1 && !cleaning.clothHeld
        ? key({ type: 'clean-confirm' }, cleaning.stage === 'bag' ? '봉투 비우기' : '청소 마치기', 'F')
        : null

    if (confirm) actions(card, confirm)
    else if (ratio >= 1 || !use) actions(card, tool)
    else actions(card, use, tool)
  }

  if (!cleaning.clothHeld) card.secondary.push(discard({ type: 'leave-cleaning' }, '청소 취소 · 진행량 초기화'))
  return card
}

export function projectDrip(
  state: GameState,
  brew: DripBrew,
  temperature: DripTemperature,
  station: 'urn' | 'grinder',
  active: boolean,
): WorkCardView {
  const batch = state.batches.find((batch) => batch.id === brew.batchId)
  if (brew.stage === 'ready' && batch && temperature === 'iced') return projectBatchWork(batch, state.time, 'urn')
  const card = emptyWork(`${brew.id}:${brew.stage}`, `${temperature.toUpperCase()} · ${DRIP_BEANS[brew.bean]}`, {
    kind: 'equipment',
    station: 'urn',
  })
  const measuring = brew.stage === 'beans' || brew.stage === 'ice'
  const tool = brew.stage === 'beans' ? '원두 용기' : '얼음 스쿱'
  const amount = brew.stage === 'beans' ? brew.beans : brew.ice
  const cmd = (
    type:
      | 'drip-filter'
      | 'drip-tool'
      | 'drip-use'
      | 'drip-confirm'
      | 'drip-grind'
      | 'drip-load'
      | 'drip-brew'
      | 'drip-mix'
      | 'drip-discard',
  ): Action => ({ type, temperature })

  if (brew.fault) {
    issue(card, feedbackText(brew.fault), '이 배치를 폐기하고 다시 준비하세요.', true, brew.fault.id)
    if (measuring) card.reading = formatQuantity(amount, 'g')
  } else if (station === 'urn' && dripStation(brew) === 'grinder') {
    if (brew.stage === 'ground' && brew.tool) card.primary = key(cmd('drip-load'), '분쇄 원두를 필터에 붓기', 'E')
    else card.note = 'BUNN G3에서 원두를 계량·분쇄한 뒤 용기를 집어 가져오세요.'
  } else if (brew.stage === 'filter') card.primary = key(cmd('drip-filter'), '새 필터 넣기', 'F')
  else if (measuring) {
    card.title = brew.stage === 'beans' ? '원두 계량' : '얼음 계량'
    card.reading = formatQuantity(amount, 'g')
    card.active = active
    const shortage = brew.stage === 'beans' && available(state, dripBeanIngredient(brew.bean)) <= 0
    const toolAction = key(cmd('drip-tool'), `${tool} ${brew.tool ? '놓기' : '집기'}`, 'G')

    if (brew.tool && !shortage)
      actions(
        card,
        key(cmd('drip-use'), `누르고 ${brew.stage === 'beans' ? '원두 담기' : '얼음 담기'}`, 'Space', 'sustain'),
        toolAction,
      )
    else if (!brew.tool && amount > 0) actions(card, key(cmd('drip-confirm'), '계량 확인', 'F'), toolAction)
    else actions(card, toolAction)

    if (shortage) issue(card, '사용할 원두가 없어요', '도구를 놓고 원두를 보충하세요.')
  } else if (brew.stage === 'grind') card.primary = key(cmd('drip-grind'), '계량한 원두 분쇄', 'Space')
  else if (brew.stage === 'ground') {
    card.note = '분쇄 완료 · 용기를 집어 URN 필터에 부어주세요.'
    card.primary = key(cmd('drip-tool'), `분쇄 원두 용기 ${brew.tool ? '놓기' : '집기'}`, 'G')
  } else if (brew.stage === 'loaded') card.primary = key(cmd('drip-brew'), '추출 시작 · 5분', 'Space')
  else if (brew.stage === 'extracting') {
    const seconds = dripRemaining(state, temperature)
    card.reading = `${Math.floor(seconds / 60)}분 ${seconds % 60}초 남음`
    card.note = '패널을 닫고 다른 일을 할 수 있어요.'
    card.progress = { label: '드립 추출', ratio: 1 - seconds / DRIP.brewSeconds, value: card.reading }
  } else if (brew.stage === 'mix') card.primary = key(cmd('drip-mix'), '얼음과 커피 혼합 완료', 'F')
  else if (brew.stage === 'ready' && batch) {
    card.title = batch.expiresAt! <= state.time ? '보온 기한 만료' : 'HOT 제공 가능'
    card.reading = formatQuantity(batch.amount, 'ml')
    card.note = `추출 완료 ${batchDate(batch.openedAt)} · 보온 기한 ${batchDate(batch.expiresAt)}`
    if (batch.expiresAt! <= state.time) issue(card, '사용 기한이 지났어요', '배치를 폐기하고 다시 추출하세요.', true)
  }

  card.secondary.push(discard(cmd('drip-discard'), '배치 폐기'))
  return card
}

export function projectWork(state: GameState, target: StationId | null, input: ActiveInput): WorkCardView | null {
  if (!target || carriedBatch(state) || state.cupDelivery || state.supplyDelivery || state.ice.bucketHeld) return null
  const cleaning = projectCleaning(state, target)
  if (cleaning) return cleaning
  if (
    state.washing &&
    !cupCount(state.cleaning?.heldCups) &&
    (target === 'wash' || (target === washDestination(state.washing.item) && state.washing.stage === 'carrying'))
  )
    return projectWashing(state, state.washing, target)
  if (state.preparation && target === 'prep' && preparationStation(state.preparation) === 'prep')
    return projectPreparation(state, state.preparation, input?.kind === 'prep')
  if (state.coldBrew && target === 'cold-prep') return projectCold(state, state.coldBrew, input?.kind === 'cold')
  return projectDrink(state, target, input?.kind === 'drink')
}
