import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { formulaWithValues, measureAmount } from '../../features/analysis/flowMeasures'
import { TRANSFER_PURPOSES, TRANSFER_PURPOSE_TEXT } from '../../features/classification/labels'
import { FlowTable } from '../../features/monthclose/FlowTable'
import type { MonthlyFlowMonth } from '../../types/metrics'
import { monthFixture } from './metricsFixtures'

/** 두 다리(보냄 −250,000, 받음 +250,000)를 모두 대출 원금 상환으로 정한 합성 달 */
function bothLegs(): MonthlyFlowMonth {
  const month = monthFixture('2030-02', 'closed')
  return {
    ...month,
    transfer_loan_principal_net: 0,
    transfer_loan_principal_sent_total: 250_000,
    transfer_loan_principal_received_total: 250_000,
    transfer_loan_principal_amount: 250_000,
    transfer_rows: month.transfer_rows.map((row) => (row.row === 'transfer_loan_principal' ? { ...row, signed_amount: 0, display_amount: 250_000 } : row)),
  }
}

describe('T106 대출 원금 상환', () => {
  it('이체 목적 고르기에 대출 원금 상환이 있다', () => {
    expect(TRANSFER_PURPOSES).toContain('loan_principal')
    expect(TRANSFER_PURPOSE_TEXT.loan_principal).toBe('대출 원금 상환')
  })

  it('양쪽 거래가 있어 순액이 0이어도 흐름표는 상환액을 한 번 보이고, 다른 줄은 그대로다', () => {
    const before = monthFixture('2030-02', 'closed')
    const month = bothLegs()
    render(<MemoryRouter><FlowTable month={month} openMeasure={null} onToggle={vi.fn()} drilldown={null} caption="마감월 흐름표" /></MemoryRouter>)
    const table = within(screen.getByRole('list', { name: '마감월 흐름표' }))
    expect(table.getByRole('button', { name: /대출 원금 상환액 \(직접 고른 상환, 위 순액과 따로 셈\)/ })).toHaveTextContent('250,000원')
    expect(table.getByRole('button', { name: /대출 원금 상환 \(이체 순액\)/ })).toHaveTextContent('0원')
    expect(measureAmount(month, 'transfer_loan_principal')).toBe(250_000)
    const labels = table.getAllByRole('button').map((button) => button.textContent ?? '')
    const netIndex = labels.findIndex((text) => text.startsWith('이체 순액'))
    expect(labels.findIndex((text) => text.startsWith('대출 원금 상환 (이체 순액)'))).toBeLessThan(netIndex)
    expect(labels.findIndex((text) => text.startsWith('대출 원금 상환액'))).toBe(netIndex + 1)
    for (const key of ['income_total', 'total_outflow', 'residual', 'living_spend', 'committed_loan_total', 'transfer_net'] as const) {
      expect(measureAmount(month, key)).toBe(measureAmount(before, key))
    }
    expect(formulaWithValues(month, 'transfer_loan_principal')).toBe('보낸 쪽 250,000원, 받은 쪽 250,000원 중 큰 값 = 250,000원 (이체 순액에는 0원)')
    expect(formulaWithValues(month, 'transfer_net')).toContain('대출 원금 상환 순액 0원')
  })

  it('한쪽 거래만 있으면 순액 줄이 이체 순액에 들어가고, 상환액 줄은 따로 같은 금액을 보인다', () => {
    const base = monthFixture('2030-03', 'closed')
    const month: MonthlyFlowMonth = {
      ...base,
      transfer_net: base.transfer_net - 200_000,
      transfer_loan_principal_net: -200_000,
      transfer_loan_principal_sent_total: 200_000,
      transfer_loan_principal_received_total: 0,
      transfer_loan_principal_amount: 200_000,
    }
    render(<MemoryRouter><FlowTable month={month} openMeasure={null} onToggle={vi.fn()} drilldown={null} caption="마감월 흐름표" /></MemoryRouter>)
    const table = within(screen.getByRole('list', { name: '마감월 흐름표' }))
    expect(table.getByRole('button', { name: /대출 원금 상환 \(이체 순액\)/ })).toHaveTextContent('-200,000원')
    expect(table.getByRole('button', { name: /대출 원금 상환액/ })).toHaveTextContent('200,000원')
    const signed = ['transfer_investment_savings', 'transfer_internal_move', 'transfer_loan_principal_net', 'transfer_card_payment', 'transfer_undecided'] as const
    expect(signed.reduce((sum, key) => sum + measureAmount(month, key), 0)).toBe(measureAmount(month, 'transfer_net'))
    expect(formulaWithValues(month, 'transfer_loan_principal_net')).toBe('받은 쪽 0원 − 보낸 쪽 200,000원 = -200,000원')
    for (const key of ['income_total', 'total_outflow', 'residual', 'living_spend'] as const) {
      expect(measureAmount(month, key)).toBe(measureAmount(base, key))
    }
  })

  it('이체 목적 줄의 부호 있는 순액 합은 이체 순액과 같다', () => {
    const month = bothLegs()
    expect(month.transfer_rows.reduce((sum, row) => sum + row.signed_amount, 0)).toBe(month.transfer_net)
  })
})
