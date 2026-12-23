import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDanger } from '../../ds/ConfirmDanger'
import { Meta } from '../../ds/layout'
import { rowClick } from '../../ds/rowClick'
import { useViewParam } from '../../hooks/useViewParam'

function Dialog({ pending = false, onConfirm = () => {} }: { pending?: boolean; onConfirm?: () => void }) {
  const [open, setOpen] = useState(true)
  return <ConfirmDanger open={open} onClose={() => setOpen(false)} title="합성 묶음 지우기" confirmPhrase="지우기" confirmLabel="지우기" pending={pending} onConfirm={onConfirm} />
}

describe('ConfirmDanger', () => {
  it('Esc로 닫히고, 저장 중에는 닫히지 않는다', () => {
    const view = render(<Dialog pending />)
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    view.rerender(<Dialog />)
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('열리면 초점이 창 안으로 들어오고, 문구를 적어야 실행된다', () => {
    const confirm = vi.fn()
    render(<Dialog onConfirm={confirm} />)
    expect(screen.getByRole('alertdialog')).toContainElement(document.activeElement as HTMLElement)
    expect(screen.getByRole('button', { name: '지우기' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/그대로 적어 주세요/), { target: { value: '지우기' } })
    fireEvent.click(screen.getByRole('button', { name: '지우기' }))
    expect(confirm).toHaveBeenCalledOnce()
  })
})

describe('useViewParam', () => {
  function View() {
    const [view, setView] = useViewParam('chart', ['graph', 'table'] as const, 'graph')
    return <><output>{view}{useLocation().search}</output><button onClick={() => setView('table')}>표</button><button onClick={() => setView('graph')}>그래프</button></>
  }
  it('고른 보기를 주소에 두고 다른 조건은 남기며, 기본값은 주소에서 뺀다', () => {
    render(<MemoryRouter initialEntries={['/?month=2030-01']}><View /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: '표' }))
    expect(screen.getByRole('status')).toHaveTextContent('table?month=2030-01&chart=table')
    fireEvent.click(screen.getByRole('button', { name: '그래프' }))
    expect(screen.getByRole('status')).toHaveTextContent('graph?month=2030-01')
  })
  it('모르는 값은 기본값으로 본다', () => {
    render(<MemoryRouter initialEntries={['/?chart=pie']}><View /></MemoryRouter>)
    expect(screen.getByRole('status')).toHaveTextContent('graph')
  })
})

it('줄 어디를 눌러도 열리되 줄 안의 단추는 따로 움직인다', () => {
  const open = vi.fn()
  render(<div onClick={rowClick(open)}><span>합성 거래</span><button>지우기</button></div>)
  fireEvent.click(screen.getByRole('button', { name: '지우기' }))
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('합성 거래'))
  expect(open).toHaveBeenCalledOnce()
})

it('Meta는 빈 값을 건너뛰고 구분 기호를 넣지 않는다', () => {
  render(<p data-testid="meta"><Meta parts={['1월 2일', null, '', '합성 카드']} /></p>)
  expect(screen.getByTestId('meta')).toHaveTextContent(/^1월 2일 합성 카드$/)
})
