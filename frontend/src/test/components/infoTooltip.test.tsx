import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { InfoTooltip } from '../../components/ui/info-tooltip'

const text = '선택한 기간의 기록만 계산합니다.'

function setup() {
  render(<><InfoTooltip label="월 흐름" content={text} /><button type="button">다른 항목</button></>)
  return screen.getByRole('button', { name: '월 흐름 설명' })
}

describe('InfoTooltip', () => {
  it('keeps the description out of the page until mouse hover', async () => {
    const trigger = setup()
    expect(screen.queryByText(text)).not.toBeInTheDocument()
    fireEvent.pointerMove(trigger, { pointerType: 'mouse' })
    expect(await screen.findByRole('tooltip')).toHaveTextContent(text)
    expect(trigger).toHaveAccessibleDescription(text)
  })

  it('opens on keyboard focus and Escape closes it without moving focus', () => {
    const trigger = setup()
    act(() => trigger.focus())
    expect(screen.getByRole('tooltip')).toHaveTextContent(text)

    fireEvent.keyDown(trigger, { key: 'Escape' })

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('toggles on touch-style pointer activation', () => {
    const trigger = setup()
    const tap = () => {
      fireEvent.pointerDown(trigger, { pointerType: 'touch' })
      fireEvent.pointerUp(trigger, { pointerType: 'touch' })
      fireEvent.click(trigger)
    }
    tap()
    expect(screen.getByRole('tooltip')).toHaveTextContent(text)
    tap()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('closes on outside interaction and on focus leaving', async () => {
    const trigger = setup()
    const outside = screen.getByRole('button', { name: '다른 항목' })
    fireEvent.click(trigger)
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
    // The dismissable layer registers pointer handling after the opening event.
    await waitFor(() => {
      fireEvent.pointerDown(outside)
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    })

    act(() => trigger.focus())
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
    act(() => outside.focus())
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('does not render an empty help trigger', () => {
    render(<InfoTooltip label="월 흐름" content={undefined} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
