// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent, screen, act } from '@testing-library/react'
import App from '../App'
import * as urlMod from '../url'

const counter = vi.hoisted(() => ({ rowRenders: 0 }))

// A finished row reads `result.stats` once each time it renders, so counting those reads counts
// row renders. The batch summary reads the same field on every update; it is switched off here.
vi.mock('../validator', async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    validateAdsTxt: (...args) => {
      const result = actual.validateAdsTxt(...args)
      const { stats } = result
      return Object.defineProperty({ ...result }, 'stats', {
        enumerable: true,
        get() { counter.rowRenders++; return stats },
      })
    },
  }
})
vi.mock('../batch', async importOriginal => ({ ...(await importOriginal()), summarizeBatch: () => null }))

// Each batch-URL completion replaces the results array. With an un-memoized BatchResultRow, or an
// inline onLoad (a new function on every update, which defeats memo() on its own), that re-renders
// every row for every completion: O(n^2) work for a batch that should cost O(n). This counts
// renders instead of timing them, because timing failed at random on a busy machine.
describe('batch URL check — rendering scales with batch size, not its square', () => {
  it('a finished row is rendered once, not again for every other row that finishes', async () => {
    const n = 60
    const resolvers = []
    vi.spyOn(urlMod, 'fetchFromUrl').mockImplementation(() => new Promise(res => { resolvers.push(res) }))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Batch URL check/ }))
    const urls = Array.from({ length: n }, (_, i) => `https://example${i}.com/app-ads.txt`)
    fireEvent.change(document.querySelector('.batch-textarea'), { target: { value: urls.join('\n') } })
    fireEvent.click(screen.getByRole('button', { name: /Check all URLs/ }))
    await act(async () => { await Promise.resolve() })

    counter.rowRenders = 0
    for (let done = 0; done < n;) {
      const ready = resolvers.splice(0)
      ready.forEach(r => r('owner,123,DIRECT\n'))
      done += ready.length
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
    }
    expect(document.querySelectorAll('.batch-stats')).toHaveLength(n)
    expect(counter.rowRenders).toBe(n)
  })
})
