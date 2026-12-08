import { useState } from 'react'
import { Input } from './input'
import { Button } from './button'

/** An accessible searchable action list, suitable for PopoverContent. */
export function Command({ label, items, onSelect }: { label: string; items: { id: string; label: string; disabled?: boolean }[]; onSelect: (id: string) => void }) {
  const [filter, setFilter] = useState('')
  const visible = items.filter((item) => item.label.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()))
  return <div role="group" aria-label={label} className="space-y-2">
    <Input aria-label={`${label} 검색`} value={filter} onChange={(event) => setFilter(event.target.value)} />
    {visible.length ? <ul className="max-h-64 overflow-auto">{visible.map((item) => <li key={item.id}><Button className="w-full justify-start" size="sm" variant="ghost" disabled={item.disabled} onClick={() => onSelect(item.id)}>{item.label}</Button></li>)}</ul> : <p role="status" className="text-sm text-muted-foreground">검색 결과 없음</p>}
  </div>
}
