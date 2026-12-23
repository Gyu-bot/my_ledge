import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CurrentInvestments } from '../../features/networth/CurrentInvestments'
import { selectedInvestments as fixture } from './sourcePolicyFixtures'

const state = vi.hoisted(() => ({ incomplete: false }))
vi.mock('../../hooks/useSourcePolicy', () => ({
  useSelectedInvestments: () => ({ data: {
    ...fixture,
    investment_total_complete: !state.incomplete,
    estimated_net_worth: state.incomplete ? null : '1020000',
    accounts: [{ ...fixture.accounts[0], effective_source: 'toss_securities_api',
      conflicts: state.incomplete ? ['missing_valuation', 'latest_sync_failed'] : [], fallback_reason: null }],
    items: [{ ...fixture.items[0], source: 'toss_securities_api' },
      ...(state.incomplete ? [{ ...fixture.items[0], source: 'toss_securities_api', product_name: '미평가', market_value: null }] : [])],
  } }),
}))

describe('현재 투자 내역', () => {
  it('한 번만 선택한 종목과 별도 추정 순자산 및 시점 차이를 표시한다', () => {
    state.incomplete = false
    render(<CurrentInvestments />)
    expect(screen.getAllByText('테스트 주식')).toHaveLength(1)
    expect(screen.getByText('1,020,000원')).toBeVisible()
    expect(screen.getByText(/평가일이 다릅니다/)).toBeVisible()
    expect(screen.queryByText(/뱅크샐러드 스냅샷/)).toBeNull()
  })

  it('이전 성공분 유지와 미평가 소계를 알리고 미평가를 0원으로 표시하지 않는다', () => {
    state.incomplete = true
    render(<CurrentInvestments />)
    expect(screen.getByText(/확인된 평가액 소계/)).toBeVisible()
    expect(screen.getByText(/최근 수집이 실패/)).toBeVisible()
    expect(screen.getByText('미평가 · 평가액 없음')).toBeVisible()
    expect(screen.getByText(/순자산 추정을 보류/)).toBeVisible()
    expect(screen.queryByText('0원')).toBeNull()
  })
})
