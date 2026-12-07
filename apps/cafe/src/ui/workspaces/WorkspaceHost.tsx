import clsx from 'clsx'
import { type ReactNode, useId, useState } from 'react'
import type { SessionController } from '../../experience/session'
import type { PanelRowView, WorkspaceView } from '../../game/player-api'
import ActionButton from '../controls/ActionButton'
import ChoiceGroup from '../controls/ChoiceGroup'
import ExpiryField from '../controls/ExpiryField'
import OrderContext from '../hud/OrderContext'
import { useNotices } from '../use-session'
import CupWorkspace from './CupWorkspace'
import WorkCard from './WorkCard'

const searchText = (value: string) => value.normalize('NFKC').replace(/\s/g, '').toLocaleLowerCase('ko')

export default function WorkspaceHost({ view, session }: { view: WorkspaceView; session: SessionController }) {
  const id = useId()
  const [tab, setTab] = useState(view.tabs[0]?.id ?? 'main')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(30)
  const [labelId, setLabelId] = useState<string | null>(null)
  const [cardId, setCardId] = useState<string | null>(null)

  const category = view.tabs.some((item) => item.id === tab) ? tab : (view.tabs[0]?.id ?? 'main')
  const needle = searchText(query)
  const availableRows = view.rows.filter((row) => !view.tabs.length || row.category === category)
  const matches = availableRows.filter((row) => (needle ? searchText(row.name).includes(needle) : row.relevant))
  const rows = matches.slice(0, limit)
  const labels = view.rows.map((row) => row.label).filter((label) => !!label)
  const writing = labels.find((label) => label.id === labelId)
  const showSearch = !!view.search && !writing && availableRows.length > 0
  const cards = view.cards.filter((card) => !card.group || card.group === category)
  const card = cards.find((card) => card.id === cardId) ?? cards[0]
  const error = useNotices(session).findLast((notice) => notice.kind === 'error' && notice.context === view.id)

  return (
    <section
      aria-label={view.title}
      className={clsx(
        'pointer-events-auto @container absolute top-20 left-3 z-8 flex flex-col',
        'max-h-[calc(100%-5.75rem)] max-w-[calc(100%-1.5rem)]',
        'rounded-2xl border border-white/60 bg-surface p-4 shadow-panel',
        'tablet:p-6 compact:p-3 tablet:compact:p-3',
        view.kind === 'cups'
          ? 'w-208 @[68rem]/hud:top-3 @[68rem]/hud:max-h-[calc(100%-1.5rem)]'
          : 'w-160 @[56rem]/hud:top-3 @[56rem]/hud:max-h-[calc(100%-1.5rem)]',
      )}
    >
      <header className="mb-4 flex shrink-0 items-start justify-between gap-3 compact:mb-2">
        <h1
          data-work-heading
          tabIndex={-1}
          id={`${id}-title`}
          className="min-w-0 flex-1 text-2xl font-semibold tracking-tight"
        >
          {view.title}
        </h1>
        <button
          type="button"
          aria-label={`${view.title} 닫기`}
          className="grid size-11 shrink-0 place-items-center rounded-full text-2xl text-muted hover:bg-control"
          onClick={() => session.closePanel()}
        >
          ×
        </button>
      </header>
      {view.order && (
        <div className="mb-4 shrink-0 border-b border-line pb-4 compact:mb-2 compact:pb-2">
          <OrderContext view={view.order} session={session} />
        </div>
      )}
      {(view.tabs.length > 0 || showSearch) && (
        <div
          className={clsx(
            'mb-4 grid shrink-0 gap-3',
            'compact:mb-2',
            view.tabs.length > 0 && showSearch && 'compact:@[35rem]:grid-cols-2',
          )}
        >
          {view.tabs.length > 0 && (
            <div
              role="tablist"
              aria-label={`${view.title} 분류`}
              className="flex shrink-0 flex-wrap items-end gap-1 rounded-xl bg-control p-1"
            >
              {view.tabs.map((item, index) => (
                <button
                  type="button"
                  role="tab"
                  key={item.id}
                  id={`${id}-tab-${item.id}`}
                  aria-controls={`${id}-panel`}
                  aria-selected={category === item.id}
                  tabIndex={category === item.id ? 0 : -1}
                  className="min-h-11 grow rounded-lg px-3 text-base aria-selected:bg-surface aria-selected:font-semibold aria-selected:shadow-sm"
                  onClick={() => {
                    setTab(item.id)
                    setLabelId(null)
                    setLimit(30)
                  }}
                  onKeyDown={(event) => {
                    let next = index

                    if (event.key === 'ArrowRight') next = (index + 1) % view.tabs.length
                    else if (event.key === 'ArrowLeft') next = (index - 1 + view.tabs.length) % view.tabs.length
                    else if (event.key === 'Home') next = 0
                    else if (event.key === 'End') next = view.tabs.length - 1
                    else return

                    event.preventDefault()
                    setTab(view.tabs[next].id)
                    document.getElementById(`${id}-tab-${view.tabs[next].id}`)?.focus()
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
          {showSearch && (
            <label className="grid shrink-0 gap-1.5 text-sm text-muted">
              <span>{view.search}</span>
              <input
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setLimit(30)
                }}
                className="min-h-11 w-full rounded-xl border border-control-line bg-control px-3.5 text-base text-ink"
              />
            </label>
          )}
        </div>
      )}
      <PanelBody
        id={`${id}-panel`}
        tabbed={view.tabs.length > 0}
        heading={view.tabs.length ? `${id}-tab-${category}` : `${id}-title`}
      >
        {view.note && <p className="mb-4 text-body leading-relaxed text-muted">{view.note}</p>}
        {error && (
          <p role="status" className="mb-4 rounded-xl bg-danger/8 p-4 text-base text-danger">
            {error.text}
          </p>
        )}
        {view.primary && (
          <div className="mb-4">
            <ActionButton action={view.primary} context={view.id} session={session} primary />
          </div>
        )}
        {view.choices.length > 0 && (
          <div className="mb-5">
            <ChoiceGroup choices={view.choices} context={view.id} session={session} />
          </div>
        )}
        {view.kind === 'cups' && <CupWorkspace view={view} session={session} />}
        {cards.length > 1 && (
          <label className="mb-4 grid gap-2 text-base">
            작업 선택
            <select
              value={card?.id}
              onChange={(event) => setCardId(event.target.value)}
              className="min-h-11 rounded-lg border border-control-line bg-control px-3"
            >
              {cards.map((card) => (
                <option key={card.id} value={card.id}>
                  {card.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {card && (
          <div className="mb-5 rounded-xl border border-line p-4">
            <WorkCard key={card.id} view={card} session={session} />
          </div>
        )}
        {writing && (
          <section className="mb-5 rounded-xl border border-line p-4">
            <button type="button" className="mb-3 min-h-11 text-base text-brand" onClick={() => setLabelId(null)}>
              ← 재고 목록
            </button>
            <ExpiryField key={writing.id} view={writing} session={session} />
          </section>
        )}
        {!writing && view.kind !== 'cups' && (
          <>
            <div className="mb-2 text-sm text-muted">
              {needle && `검색 결과 ${matches.length}개`}
              {matches.length > limit && ` · ${limit}개 표시`}
            </div>
            <div className="divide-y divide-line">
              {rows.map((row) => (
                <InventoryRow key={row.id} view={row} session={session} onLabel={() => setLabelId(row.label!.id)} />
              ))}
            </div>
            {matches.length > limit && (
              <button
                type="button"
                className="mt-4 min-h-11 w-full rounded-xl bg-control px-4 text-base"
                onClick={() => setLimit((value) => value + 30)}
              >
                30개 더 보기
              </button>
            )}
            {!rows.length && !cards.length && !view.primary && (
              <p className="py-4 text-base text-muted">
                {needle ? '찾는 항목이 없어요. 다른 이름으로 검색하세요.' : view.empty}
              </p>
            )}
          </>
        )}
      </PanelBody>
    </section>
  )
}

function InventoryRow({
  view,
  session,
  onLabel,
}: {
  view: PanelRowView
  session: SessionController
  onLabel: () => void
}) {
  const error = useNotices(session).findLast((notice) => notice.kind === 'error' && notice.context === view.id)

  return (
    <section className="grid gap-3 py-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-lg leading-snug font-semibold">{view.name}</h3>
        {view.status && (
          <span
            data-tone={view.tone}
            className={clsx(
              'rounded-md bg-control px-2 py-1 text-sm text-muted',
              'data-[tone=error]:bg-danger/8 data-[tone=error]:text-danger data-[tone=attention]:text-brand',
            )}
          >
            {view.status}
          </span>
        )}
      </header>
      {view.note && <p className="text-lg leading-relaxed text-muted">{view.note}</p>}
      {error && (
        <p role="status" className="rounded-xl bg-danger/8 p-3 text-base text-danger">
          {error.text}
        </p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        {view.actions.map((action) => (
          <ActionButton key={action.id} action={action} context={view.id} session={session} compact />
        ))}
        {view.label && (
          <button
            type="button"
            className="min-h-11 rounded-xl border border-control-line bg-control px-3 py-2 text-lg"
            onClick={onLabel}
          >
            라벨 쓰기
          </button>
        )}
        {view.reference && (
          <button
            type="button"
            className="min-h-11 px-2 text-base text-brand underline underline-offset-4"
            onClick={() => session.openGuide(view.reference!)}
          >
            기준 보기
          </button>
        )}
      </div>
    </section>
  )
}

function PanelBody({
  id,
  tabbed,
  heading,
  children,
}: {
  id: string
  tabbed: boolean
  heading: string
  children: ReactNode
}) {
  const className = 'min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin]'
  if (tabbed)
    return (
      <div id={id} role="tabpanel" aria-labelledby={heading} className={className}>
        {children}
      </div>
    )

  return (
    <section id={id} aria-labelledby={heading} className={className}>
      {children}
    </section>
  )
}
