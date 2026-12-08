import { fireEvent, screen } from '@testing-library/react'
import { expect } from 'vitest'

export function expectInfoTooltip(trigger: HTMLElement, content: string | RegExp) {
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(trigger)
  expect(screen.getByRole('tooltip')).toHaveTextContent(content)
  fireEvent.keyDown(trigger, { key: 'Escape' })
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
}
