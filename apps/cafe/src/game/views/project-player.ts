import { STATIONS, type StationId } from '../../content/stations'
import { dripTemperatures } from '../equipment/drip-coffee/rules'
import { rackCount } from '../housekeeping/washing/rules'
import { carriedBatch } from '../inventory/batches'
import type { JobView, PlayerView, WorkFocus } from '../player-api'
import type { GameState } from '../state'
import type { ActiveInput } from '../work-context'
import { objective } from './guidance'
import { projectLedger } from './project-ledger'
import { projectOrder } from './project-order'
import { projectWork } from './project-work'
import { projectWorkspace } from './project-workspace'
import { stationPrompt } from './station-prompt'

const clock = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', hour12: false, hour: '2-digit', minute: '2-digit' })

export function projectJobs(state: GameState, target: StationId | null): JobView[] {
  const jobs: JobView[] = state.jobs.map((job) => {
    const seconds = Math.max(0, Math.ceil(job.endsAt - state.time))
    let remaining = `${seconds}초 남음`
    if (seconds >= 60) remaining = `${Math.floor(seconds / 60)}분 ${seconds % 60}초 남음`

    if (seconds >= 3600) {
      const minutes = Math.ceil(seconds / 60)
      remaining = `${Math.floor(minutes / 60)}시간 ${minutes % 60}분 남음`
    }

    return {
      related: job.station === target || (!!job.cupId && job.cupId === state.cup?.id),
      id: `job:${job.id}`,
      station: job.station,
      title: job.label,
      remaining,
      ready: false,
      next: null,
    }
  })
  if (state.dishwasher.clean && rackCount(state.dishwasher.rack))
    jobs.push({
      id: 'ready:dishwasher',
      station: 'dishwasher',
      title: '식기세척기',
      remaining: '완료',
      related: true,
      ready: true,
      next: '후드를 올리고 랙을 건조대에 꺼내기',
    })
  if (state.coldBrew?.stage === 'finished')
    jobs.push({
      id: `ready:${state.coldBrew.id}`,
      station: 'cold-prep',
      title: '콜드 브루 추출',
      remaining: '완료',
      related: true,
      ready: true,
      next: '용기에 회수',
    })

  for (const temperature of dripTemperatures) {
    const brew = state.drip[temperature]
    if (
      brew &&
      (['ice', 'mix'].includes(brew.stage) || brew.fault || (temperature === 'iced' && brew.stage === 'ready'))
    )
      jobs.push({
        id: `ready:${brew.id}`,
        station: 'urn',
        title: `${temperature.toUpperCase()} 드립`,
        remaining: brew.fault ? '확인 필요' : '추출 완료',
        related: true,
        ready: true,
        next: brew.stage === 'ready' ? '기한·잔량 확인' : '후속 준비 이어가기',
      })
  }

  if (state.foodWork?.stage === 'heating')
    jobs.push({
      id: `food:${state.foodWork.lineId}`,
      station: 'food-oven',
      title: '푸드 가열',
      remaining: `${Math.max(0, Math.ceil((state.foodWork.heatingEndsAt ?? state.time) - state.time))}초 남음`,
      ready: false,
      related: true,
      next: null,
    })
  if (state.foodWork?.stage === 'heated' && state.foodWork.location === 'food-oven')
    jobs.push({
      id: `food:${state.foodWork.lineId}`,
      station: 'food-oven',
      title: '푸드 가열',
      remaining: '완료',
      related: true,
      ready: true,
      next: '푸드를 집어 픽업대로 운반',
    })
  return jobs
}

type CachedValue = { dependencies: readonly unknown[]; value: unknown }

export function createPlayerProjection() {
  const cache = new Map<string, CachedValue>()

  function read<T>(key: string, dependencies: readonly unknown[], calculate: () => T): T {
    const previous = cache.get(key)
    if (
      previous &&
      previous.dependencies.length === dependencies.length &&
      dependencies.every((value, index) => Object.is(value, previous.dependencies[index]))
    )
      return previous.value as T
    const value = calculate()
    cache.set(key, { dependencies, value })
    return value
  }

  return (
    state: GameState,
    target: StationId | null,
    panel: StationId | null,
    input: ActiveInput,
    detailed: boolean,
    focus: WorkFocus | null = null,
  ): PlayerView => {
    const second = Math.ceil(state.time)
    const workDependencies = [
      state.cup,
      state.preparation,
      state.coldBrew,
      state.drip,
      state.washing,
      state.cleaning,
      state.batches,
      state.tools,
      state.jobs,
      state.customer?.stage,
      state.supplyDelivery,
      state.cupDelivery,
      state.ice,
      state.foodWork,
      state.sale,
      state.waitingOrders,
      state.reusableCups,
      state.disposableCups,
      state.foodBatches,
      state.dishwasher,
      state.tables,
      state.condiment,
      state.dirtyBar,
      state.trash,
      state.supplies,
      state.cash,
      state.cow,
      state.grindSetting,
      state.phase,
      second,
    ]
    const goal = read('goal', [focus, ...workDependencies], () => objective(state, focus))
    const prompt = read('prompt', [target, ...workDependencies, state.supplies], () =>
      target ? stationPrompt(state, target) : null,
    )

    return {
      reference: carriedBatch(state) ? { kind: 'storage', batchId: carriedBatch(state)!.id } : { kind: 'current' },
      order: read('order', [state.sale, state.cup?.orderLineId, state.cup?.craft.cursor], () => projectOrder(state)),
      objective: read('objective', [goal], () => ({
        station: goal.station,
        place: goal.station ? STATIONS[goal.station].name : null,
        task: goal.blocker?.fix ?? goal.task,
        reason: goal.blocker?.reason ?? null,
        fault: !!goal.blocker?.fault,
      })),
      prompt: read('public-prompt', [target, prompt], () =>
        target && prompt
          ? {
              station: target,
              name: STATIONS[target].name,
              verb: 'verb' in prompt ? prompt.verb : null,
              object: 'object' in prompt ? prompt.object : prompt.status,
            }
          : null,
      ),
      work: panel ? null : read('work', [target, input, ...workDependencies], () => projectWork(state, target, input)),
      workspace: panel
        ? read(
            'workspace',
            [
              panel,
              input,
              ...workDependencies,
              state.cash,
              state.foodBatches,
              state.dishwasher,
              state.supplies,
              state.disposableCups,
              state.reusableCups,
              state.cow,
              state.grindSetting,
            ],
            () => projectWorkspace(state, panel, input),
          )
        : null,
      jobs: read(
        'jobs',
        [
          target,
          state.jobs,
          state.dishwasher,
          state.coldBrew?.stage,
          state.coldBrew?.id,
          state.drip,
          state.foodWork,
          second,
        ],
        () => projectJobs(state, target),
      ),
      clock: read('clock', [Math.floor(state.time / 60)], () => clock.format(new Date(state.time * 1000))),
      day: state.day,
      phase: state.phase,
      ledger: detailed || state.phase === 'summary' ? read('ledger', [state], () => projectLedger(state)) : null,
      handId: carriedBatch(state)?.id ?? (state.cup?.craft.location === 'hand' ? state.cup.id : null),
    }
  }
}
