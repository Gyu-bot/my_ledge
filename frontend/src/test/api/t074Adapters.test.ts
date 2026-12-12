import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { metricsApi } from '../../api/metrics'
import { natureApi } from '../../api/nature'
import { transactionApi } from '../../api/transactions'

const fetcher = vi.fn<typeof fetch>()
const url = (index: number) => new URL(String(fetcher.mock.calls[index][0]), 'http://localhost')

beforeEach(() => {
  fetcher.mockReset().mockImplementation(async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }))
  vi.stubGlobal('fetch', fetcher)
})
afterEach(() => vi.unstubAllGlobals())

describe('T074 adapters', () => {
  it('preserves explicit empty category, merchant and commitment-kind filters', async () => {
    await metricsApi.readSpendCube({ group_by: ['period', 'effective_category_major'], effective_category_major: '', effective_category_minor: '', one_off: 'only', spend_scope: 'living' })
    await metricsApi.spendCube({ group_by: ['merchant'], effective_category_major: '미분류', merchant: '' })
    await metricsApi.readContributions({ category: '', lists: 'monthly', baseline: 'previous_month', one_off: 'include', spend_scope: 'total' })
    await metricsApi.contributions({ category: '', one_off: 'only', spend_scope: 'living' })
    await transactionApi.list({ category_major: '', category_minor: '', merchant: '', commitment_kind: '', sort: 'abs_amount_desc', adjustability_source: 'category_commitment', one_off: 'exclude', spend_scope: 'living' })
    expect(url(0).pathname).toBe('/api/v1/read/spend-cube')
    expect(Object.fromEntries(url(0).searchParams)).toEqual({ group_by: 'period,effective_category_major', effective_category_major: '', effective_category_minor: '', one_off: 'only', spend_scope: 'living' })
    expect(url(1).searchParams.get('effective_category_major')).toBe('미분류')
    expect(url(1).searchParams.get('merchant')).toBe('')
    expect(Object.fromEntries(url(2).searchParams)).toMatchObject({ category: '', lists: 'monthly', baseline: 'previous_month', one_off: 'include', spend_scope: 'total' })
    expect(Object.fromEntries(url(3).searchParams)).toMatchObject({ category: '', one_off: 'only', spend_scope: 'living' })
    expect(Object.fromEntries(url(4).searchParams)).toMatchObject({ category_major: '', category_minor: '', merchant: '', commitment_kind: '', sort: 'abs_amount_desc', adjustability_source: 'category_commitment', one_off: 'exclude', spend_scope: 'living' })
    await transactionApi.list({ category_major: '미분류' })
    expect(url(5).searchParams.has('category_minor')).toBe(false)
    expect(url(5).searchParams.get('category_major')).toBe('미분류')
    await transactionApi.list({ uncategorized_major: true })
    expect(Object.fromEntries(url(6).searchParams)).toEqual({ uncategorized_major: 'true' })
  })

  it('routes hygiene, unconfirmed installment mappings and both atomic bulk writes', async () => {
    await metricsApi.readHygieneSummary()
    await transactionApi.listInstallmentMappings({ unconfirmed_only: true })
    await natureApi.bulkSetAdjustability({ transaction_ids: [1, 2], adjustability: null })
    await natureApi.bulkSetTransferPurpose({ transaction_ids: [3], purpose: 'internal_move' })
    expect(url(0).pathname).toBe('/api/v1/read/hygiene-summary')
    expect(url(1).pathname).toBe('/api/v1/installment-transaction-links')
    expect(url(1).searchParams.get('unconfirmed_only')).toBe('true')
    expect(url(2).pathname).toBe('/api/v1/nature/transactions/bulk-adjustability')
    expect(fetcher.mock.calls[2][1]).toMatchObject({ method: 'PUT', body: '{"transaction_ids":[1,2],"adjustability":null}' })
    expect(url(3).pathname).toBe('/api/v1/transfer-purposes/transactions/bulk')
    expect(fetcher.mock.calls[3][1]).toMatchObject({ method: 'PUT', body: '{"transaction_ids":[3],"purpose":"internal_move"}' })
  })
})
