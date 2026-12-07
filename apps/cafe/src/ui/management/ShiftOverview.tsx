import { useState } from 'react'
import type { SessionController } from '../../experience/session'
import { usePlayer } from '../use-session'

export default function ShiftOverview({ session, summary = false }: { session: SessionController; summary?: boolean }) {
  const { ledger, objective, jobs } = usePlayer(session)
  const [tab, setTab] = useState(summary ? 'ledger' : 'work')

  if (!ledger) return <p role="status">매장 기록을 읽는 중…</p>
  const pending = ledger.tasks.filter((task) => task.place !== objective.place || task.task !== objective.task)

  return (
    <div className="text-base">
      <nav aria-label="매장 현황 분류" className="mb-5 flex gap-2">
        {[
          ['work', '할 일'],
          ['ledger', '운영 기록'],
        ].map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            className="min-h-11 grow rounded-xl border border-control-line bg-control px-4 aria-pressed:border-brand aria-pressed:bg-brand/8 aria-pressed:font-semibold"
            onClick={() => setTab(id)}
          >
            {name}
          </button>
        ))}
      </nav>
      {tab === 'work' && (
        <>
          <section className="mb-4 rounded-xl bg-brand/8 p-4">
            <p className="mb-1 text-sm text-brand">지금 할 일</p>
            <h3 className="text-lg font-semibold">{objective.place}</h3>
            <p className="mt-1">
              {objective.reason ? `${objective.reason} · ` : ''}
              {objective.task}
            </p>
          </section>
          <h3 className="mb-2 text-lg font-semibold">
            {ledger.phase === 'closing' ? '마감 전에 처리할 일' : '남은 업무'}
          </h3>
          <ul className="divide-y divide-line">
            {pending.map((task) => (
              <li key={task.id} className="grid gap-1 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <strong className="font-medium">{task.place}</strong>
                  {task.count && <span className="text-body text-muted">{task.count}</span>}
                </div>
                <p>{task.task}</p>
              </li>
            ))}
          </ul>
          {!pending.length && <p className="py-3 text-muted">남은 정리가 없어요.</p>}
          {jobs.length > 0 && (
            <section className="mt-5 border-t border-line pt-4">
              <h3 className="mb-2 text-lg font-semibold">장비 진행 상태</h3>
              {jobs.map((job) => (
                <p key={job.id} className="py-2">
                  {job.title} · {job.remaining}
                  {job.next && <span className="mt-1 block text-body text-brand">{job.next}</span>}
                </p>
              ))}
              <p className="mt-2 text-sm text-muted">콜드 브루 추출은 다음 날에도 이어져요.</p>
            </section>
          )}
          {ledger.customer && <p className="mt-4 text-body text-muted">손님 · {ledger.customer}</p>}
        </>
      )}
      {tab === 'ledger' && (
        <>
          <dl className="mb-6 grid grid-cols-2 gap-4">
            {ledger.headline.map((item) => (
              <div key={item.label} className="rounded-xl bg-control p-4">
                <dt className="text-body text-muted">{item.label}</dt>
                <dd className="mt-2 text-2xl font-semibold tabular-nums">{item.value}</dd>
              </div>
            ))}
          </dl>
          <details className="border-y border-line py-4">
            <summary className="min-h-11 text-lg font-semibold">금액 상세</summary>
            <dl className="divide-y divide-line">
              {ledger.balances.map((item) => (
                <div key={item.label} className="flex flex-wrap justify-between gap-2 py-3">
                  <dt className="text-muted">{item.label}</dt>
                  <dd className="tabular-nums">{item.value}</dd>
                </div>
              ))}
            </dl>
          </details>
          {ledger.details.map((detail) => (
            <details key={detail.title} className="border-b border-line py-4">
              <summary className="min-h-11 text-lg font-semibold">{detail.title}</summary>
              <dl className="space-y-3">
                {detail.rows.map((item, i) => (
                  <div key={`${item.label}:${i}`} className="flex flex-wrap justify-between gap-2">
                    <dt>{item.label}</dt>
                    <dd className="tabular-nums">{item.value}</dd>
                  </div>
                ))}
              </dl>
            </details>
          ))}
        </>
      )}
      {summary && (
        <button
          type="button"
          className="mt-6 min-h-12 w-full rounded-xl bg-brand px-4 py-3 text-left text-lg font-semibold text-white"
          onClick={() => session.act({ type: 'next-day' })}
        >
          다음 날 시작 →
        </button>
      )}
    </div>
  )
}
