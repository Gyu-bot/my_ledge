import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { categoryIcon } from '../../ds/categoryIcon'
import { IconCircle, PageBody, Panel, Section, ShareBar, SwatchLegend } from '../../ds/layout'
import { Pick } from '../../ds/Pick'
import { rowClick } from '../../ds/rowClick'
import { RowsSkeleton, Skeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { EM_DASH, formatNetWon, formatPct } from '../../ds/format'
import { useDataStatus, useSpendCube } from '../../hooks/useMetrics'
import { useCategoryDefaults, useDeleteCategoryDefault, useSetCategoryDefault } from '../../hooks/useNature'
import { useTransactionFilterOptions } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { cn } from '../../lib/utils'
import type { AdjustabilityValue, CategoryAdjustabilityDefault } from '../../types/nature'
import { lastMonths } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { ADJUSTABILITY_HELP, ADJUSTABILITY_TEXT, categoryText } from '../classification/labels'

type Choice = '' | AdjustabilityValue

function keyOf(major: string, minor: string | null): string {
  return `${major}\u0000${minor ?? ''}`
}

interface RowProps {
  major: string
  minor: string | null
  current: CategoryAdjustabilityDefault | undefined
  inherited: AdjustabilityValue | null
  undecided: number
  spent: number | null
  /** 대분류 줄에서만: 소분류를 펼치는 단추 */
  minorGroup?: { count: number; overridden: number; open: boolean; toggle: () => void }
}

const ROW = 'grid items-center gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_130px_250px] md:px-[18px]'

function DefaultRow({ major, minor, current, inherited, undecided, spent, minorGroup }: RowProps) {
  const hasWrite = useWriteAccess()
  const setDefault = useSetCategoryDefault()
  const deleteDefault = useDeleteCategoryDefault()
  const value: Choice = current?.adjustability ?? ''
  const pending = setDefault.isPending || deleteDefault.isPending
  const name = categoryText(major, minor)

  async function change(next: Choice) {
    if (next === value) return
    try {
      if (next === '') {
        if (!current) return
        await deleteDefault.mutateAsync(current.id)
        const previous = current.adjustability
        toast.success(`'${name}' 기본값을 지웠습니다`, {
          action: {
            label: '되돌리기',
            onClick: () => void setDefault.mutateAsync({ category_major: major, category_minor: minor, adjustability: previous }),
          },
        })
      } else {
        await setDefault.mutateAsync({ category_major: major, category_minor: minor, adjustability: next })
        toast.success(`'${name}' 기본값을 '${ADJUSTABILITY_TEXT[next]}'(으)로 정했습니다`)
      }
    } catch (error) {
      toast.error('기본값을 저장하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  return (
    <div className={cn(ROW, minor ? 'bg-bg-side' : 'hover:bg-bg-hover', minorGroup?.count && 'cursor-pointer')} onClick={minorGroup?.count ? rowClick(minorGroup.toggle) : undefined}>
      <div className={cn('flex min-w-0 items-center gap-3', minor && 'pl-12')}>
        {minor ? null : <IconCircle icon={categoryIcon(major)} />}
        <div className="min-w-0">
          <p className={cn('break-words text-label', !minor && 'font-semibold')}>{minor ?? major}</p>
          <p className="tnum flex flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground">
            {minorGroup && minorGroup.count > 0 ? (
              <button type="button" aria-expanded={minorGroup.open} onClick={minorGroup.toggle} className="inline-flex items-center gap-0.5 rounded-sm hover:text-foreground hover:underline">
                소분류 {minorGroup.count}개{minorGroup.overridden > 0 ? `, 따로 정한 것 ${minorGroup.overridden}개` : ''}
                <ChevronDown aria-hidden="true" className={cn('size-3 transition-transform duration-fast', minorGroup.open && 'rotate-180')} />
              </button>
            ) : null}
            {undecided !== 0 ? <span className="text-warn">미정 {formatNetWon(undecided)}</span> : null}
          </p>
        </div>
      </div>
      <p className="tnum hidden text-right text-label md:block">{spent == null ? EM_DASH : formatNetWon(spent)}</p>
      <Pick className="justify-self-end" label={`${name} 조정 가능성 기본값`} value={value || 'none'} disabled={!hasWrite || pending}
        onChange={(next) => void change(next === 'none' ? '' : next)}
        options={[
          { value: 'none', label: minor ? '대분류 따름' : '정하지 않음', title: minor ? `대분류 값: ${inherited ? ADJUSTABILITY_TEXT[inherited] : '정하지 않음'}` : undefined },
          { value: 'protected', label: ADJUSTABILITY_TEXT.protected, title: ADJUSTABILITY_HELP.protected },
          { value: 'adjustable', label: ADJUSTABILITY_TEXT.adjustable, title: ADJUSTABILITY_HELP.adjustable },
        ]} />
    </div>
  )
}

const DESCRIPTION = `보호: ${ADJUSTABILITY_HELP.protected}, 조정 가능: ${ADJUSTABILITY_HELP.adjustable}`

const SHARES = [
  { key: 'protected', label: '보호', color: 'var(--ds-chart-1)' },
  { key: 'adjustable', label: '조정 가능', color: 'var(--ds-flow-adjustable)' },
  { key: 'undecided', label: '정하지 않음', color: 'var(--ds-flow-undecided)' },
] as const

function DefaultsSkeleton() {
  return (
    <PageBody>
      <Section level={3} title="최근 12개월 지출의 구분">
        <Panel className="grid gap-3.5 p-4 md:p-5"><Skeleton className="h-8 w-full rounded-md" /><Skeleton className="h-[18px] w-3/4" /></Panel>
      </Section>
      <Section level={3} title="카테고리마다 정한 값" description={DESCRIPTION}><RowsSkeleton rows={10} height={65} /></Section>
    </PageBody>
  )
}

/** 카테고리 단위 조정 가능성 기본값 — 거래 지정·정기 지급 값이 없을 때 적용된다(2.2). */
export function CategoryDefaultsEditor() {
  const options = useTransactionFilterOptions()
  const defaults = useCategoryDefaults()
  const undecided = useSpendCube({ group_by: ['effective_category_major', 'effective_category_minor'], adjustability: 'undecided', limit: 2000 })
  const status = useDataStatus()
  const endPeriod = status.data?.in_progress_period ?? status.data?.as_of.last_closed_period ?? null
  const months = endPeriod ? lastMonths(endPeriod, 12) : []
  const recent = useSpendCube(months.length ? {
    group_by: ['effective_category_major', 'effective_category_minor', 'adjustability'], start_period: months[0], end_period: months[months.length - 1], limit: 2000,
  } : null)
  const [filter, setFilter] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  // 금액이 늦게 오면 줄 순서가 바뀐다. 모두 온 뒤에 한 번만 그린다.
  if (options.isLoading || defaults.isLoading || undecided.isLoading || status.isLoading || recent.isLoading) return <DefaultsSkeleton />
  if (options.error || defaults.error) {
    return <ErrorState message={loadErrorMessage(options.error ?? defaults.error)} onRetry={() => { void options.refetch(); void defaults.refetch() }} />
  }

  const byKey = new Map((defaults.data?.items ?? []).map((item) => [keyOf(item.category_major, item.category_minor), item]))
  const undecidedByMajor = new Map<string, number>()
  const undecidedByMinor = new Map<string, number>()
  for (const row of undecided.data?.rows ?? []) {
    const major = row.effective_category_major ?? ''
    undecidedByMajor.set(major, (undecidedByMajor.get(major) ?? 0) + row.amount)
    if (row.effective_category_minor) {
      const key = keyOf(major, row.effective_category_minor)
      undecidedByMinor.set(key, (undecidedByMinor.get(key) ?? 0) + row.amount)
    }
  }
  const spentBy = new Map<string, number>()
  const byValue = new Map<string, number>()
  for (const row of recent.data?.rows ?? []) {
    const major = row.effective_category_major ?? ''
    const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + row.amount)
    add(spentBy, keyOf(major, null))
    if (row.effective_category_minor) add(spentBy, keyOf(major, row.effective_category_minor))
    if (row.adjustability) add(byValue, row.adjustability)
  }
  const spentOf = (major: string, minor: string | null) => recent.data ? spentBy.get(keyOf(major, minor)) ?? 0 : null
  const parts = SHARES.map(({ key, label, color }) => ({ label, color, amount: byValue.get(key) ?? 0 }))
  const allSpent = parts.reduce((sum, part) => sum + part.amount, 0)
  const majors = [...(options.data?.category_options ?? [])]
    .filter((major) => !filter || major.includes(filter) || (options.data?.category_minor_options_by_major[major] ?? []).some((minor) => minor.includes(filter)))
    .sort((a, b) => (undecidedByMajor.get(b) ?? 0) - (undecidedByMajor.get(a) ?? 0) || (spentOf(b, null) ?? 0) - (spentOf(a, null) ?? 0) || a.localeCompare(b, 'ko'))
  const known = new Set((options.data?.category_options ?? []).flatMap((major) => [keyOf(major, null), ...(options.data?.category_minor_options_by_major[major] ?? []).map((minor) => keyOf(major, minor))]))
  const orphans = (defaults.data?.items ?? []).filter((item) => !known.has(keyOf(item.category_major, item.category_minor)))

  function toggle(major: string) {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(major)) next.delete(major)
      else next.add(major)
      return next
    })
  }

  return (
    <PageBody>
      {allSpent > 0 && parts.every((part) => part.amount >= 0) ? (
        <Section level={3} title="최근 12개월 지출의 구분" help="거래나 정기 지급에서 따로 정한 값도 들어 있습니다.">
          <Panel className="grid gap-3.5 p-4 md:p-5">
            <ShareBar parts={parts} />
            <SwatchLegend label="조정 가능성별 비중" items={parts.map((part) => [part.color, `${part.label} ${formatPct(part.amount / allSpent * 100)}, ${formatNetWon(part.amount)}`])} />
          </Panel>
        </Section>
      ) : null}
      <Section level={3} title="카테고리마다 정한 값" description={DESCRIPTION}
        help="거래에서 직접 정한 값과 정기 지급 묶음의 값이 있으면 그 값이 먼저입니다. 지난 거래와 앞으로 가져올 거래에 모두 적용됩니다. 카테고리 이름은 바꾸지 않습니다."
        action={<Input aria-label="카테고리 찾기" placeholder="카테고리 찾기" value={filter} onChange={(event) => setFilter(event.target.value)} className="w-40" />}>
        {majors.length === 0 ? <Panel className="p-5"><EmptyState message={filter ? '맞는 카테고리가 없습니다.' : '카테고리가 없습니다. 거래를 가져오면 카테고리가 생깁니다.'} /></Panel> : (
          <Panel>
            <div aria-hidden="true" className={cn(ROW, 'hidden border-b border-ui-border bg-bg-side py-2 text-caption text-muted-foreground md:grid')}><span>카테고리</span><span className="text-right">12개월 지출</span><span className="text-right">기본값</span></div>
            <ul aria-label="카테고리 기본값">
              {majors.map((major) => {
                const minors = options.data?.category_minor_options_by_major[major] ?? []
                const majorDefault = byKey.get(keyOf(major, null))
                const open = expanded.has(major)
                return (
                  <li key={major} className="border-t border-ui-border first:border-t-0">
                    <DefaultRow major={major} minor={null} current={majorDefault} inherited={null} undecided={undecidedByMajor.get(major) ?? 0} spent={spentOf(major, null)}
                      minorGroup={{ count: minors.length, overridden: minors.filter((minor) => byKey.has(keyOf(major, minor))).length, open, toggle: () => toggle(major) }} />
                    {open ? minors.map((minor) => (
                      <DefaultRow key={minor} major={major} minor={minor} current={byKey.get(keyOf(major, minor))} inherited={majorDefault?.adjustability ?? null}
                        undecided={undecidedByMinor.get(keyOf(major, minor)) ?? 0} spent={spentOf(major, minor)} />
                    )) : null}
                  </li>
                )
              })}
            </ul>
          </Panel>
        )}
      </Section>
      {orphans.length > 0 ? (
        <Section level={3} title="지금 거래에 없는 카테고리" description="거래는 없지만 기본값이 남아 있습니다.">
          <Panel>
            {orphans.map((item) => (
              <div key={item.id} className="flex items-center gap-3 border-t border-ui-border px-4 py-2.5 text-label first:border-t-0 md:px-[18px]">
                <span className="min-w-0 flex-1 break-words">{categoryText(item.category_major, item.category_minor)}</span>
                <Badge variant="neutral">{ADJUSTABILITY_TEXT[item.adjustability]}</Badge>
                <DefaultRemove item={item} />
              </div>
            ))}
          </Panel>
        </Section>
      ) : null}
    </PageBody>
  )
}

function DefaultRemove({ item }: { item: CategoryAdjustabilityDefault }) {
  const hasWrite = useWriteAccess()
  const remove = useDeleteCategoryDefault()
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={!hasWrite || remove.isPending}
      onClick={() => void remove.mutateAsync(item.id).then(
        () => toast.success('기본값을 지웠습니다'),
        (error: unknown) => toast.error('지우지 못했습니다', { description: writeErrorMessage(error) }),
      )}
    >
      지우기
    </Button>
  )
}
