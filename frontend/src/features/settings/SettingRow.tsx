import { Children, cloneElement, useId, type ReactElement, type ReactNode } from 'react'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Checkbox } from '../../components/ui/checkbox'
import { cn } from '../../lib/utils'

const ROW = 'grid items-center gap-x-6 gap-y-2.5 border-t border-ui-border px-4 py-3 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_auto] md:px-[18px]'

/** 왼쪽에 이름과 설명, 오른쪽에 값이나 조작을 두는 설정 한 줄. */
export function SettingRow({ title, description, help, children, className }: {
  title: string
  description?: ReactNode
  help?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <div className={cn(ROW, className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-1"><h3 className="text-label font-semibold">{title}</h3><InfoTooltip label={title} content={help} /></div>
        {description ? <div className="text-caption text-muted-foreground">{description}</div> : null}
      </div>
      {children ? <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">{children}</div> : null}
    </div>
  )
}

/** 입력 칸이 하나인 설정 한 줄. 이름과 설명을 입력 칸에 이어 준다. */
export function SettingField({ label, description, help, unit, children }: {
  label: string
  description?: ReactNode
  help?: ReactNode
  unit?: string
  children: ReactElement<{ id?: string; className?: string; 'aria-describedby'?: string }>
}) {
  const id = useId()
  const child = Children.only(children)
  const described = [description ? `${id}-text` : '', unit ? `${id}-unit` : ''].filter(Boolean).join(' ')
  return (
    <div className={ROW}>
      <div className="min-w-0">
        <div className="flex items-center gap-1"><label htmlFor={id} className="text-label font-semibold">{label}</label><InfoTooltip label={label} content={help} /></div>
        {description ? <div id={`${id}-text`} className="text-caption text-muted-foreground">{description}</div> : null}
      </div>
      <div className="flex min-w-0 items-center gap-2">
        {cloneElement(child, { id, 'aria-describedby': described || undefined, className: cn('min-h-9 min-w-0 flex-1 text-label sm:flex-none', child.props.className) })}
        {unit ? <span id={`${id}-unit`} className="shrink-0 text-caption text-muted-foreground">{unit}</span> : null}
      </div>
    </div>
  )
}

/** 체크 칸 하나와 그 뜻. */
export function SettingCheck({ label, name, checked, disabled, onChange }: {
  label: string
  /** 보이는 글만으로 뜻이 모자랄 때 읽기 도구에 들려줄 이름 */
  name?: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="inline-flex min-h-8 items-center gap-2 text-label">
      <Checkbox aria-label={name} checked={checked} disabled={disabled} onCheckedChange={(value) => onChange(value === true)} />
      {label}
    </label>
  )
}

/** 묶음 맨 아래의 저장 줄. */
export function SettingFoot({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-ui-border px-4 py-3 md:px-[18px]">
      {note ? <div className="mr-auto min-w-0 text-caption text-muted-foreground">{note}</div> : null}
      {children}
    </div>
  )
}
