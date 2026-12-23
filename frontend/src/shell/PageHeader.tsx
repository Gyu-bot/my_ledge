import { useContext, type ReactNode } from 'react'
import { InfoTooltip } from '../components/ui/info-tooltip'
import { cn } from '../lib/utils'
import { HeaderStatusContext, InSectionContext } from './headerContext'

interface PageHeaderProps {
  title: string
  /** 이 화면이 무엇을 보여 주는지 한 줄 */
  lead?: ReactNode
  /** 기간·기준처럼 화면 전체에 걸리는 조작 */
  controls?: ReactNode
  help?: ReactNode
  /** 건수 같은 짧은 메타 */
  meta?: ReactNode
  className?: string
}

/** 화면 제목 줄. 메뉴 바로 아래 화면이면 h1, 하위 화면이면 h2로 그린다. */
export function PageHeader({ title, lead, controls, meta, help, className }: PageHeaderProps) {
  const status = useContext(HeaderStatusContext)
  const inSection = useContext(InSectionContext)
  const Heading = inSection ? 'h2' : 'h1'
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-5 gap-y-3', inSection ? 'mb-4' : 'mb-6', className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <Heading className={inSection ? 'text-title' : 'text-2xl font-medium tracking-tight sm:text-page'}>{title}</Heading>
          <InfoTooltip label={title} content={help} />
        </div>
        {lead ? <p className={cn('text-muted-foreground', inSection ? 'text-caption' : 'text-body')}>{lead}</p> : null}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {meta ? <div className="flex items-center gap-2 text-caption text-muted-foreground">{meta}</div> : null}
        {!inSection && status}
        {controls}
      </div>
    </header>
  )
}
