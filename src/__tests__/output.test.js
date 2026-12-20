import { describe, it, expect } from 'vitest'
import { validateAdsTxt } from '../validator.js'
import { sortCleanedOutput, sortRecordsForExport, fixLineFor, applyAllFixes, normalizeLineEndings, removeIssueLine, summarizeByNetwork, hasHighResellerRatio } from '../output.js'

describe('sortCleanedOutput', () => {
  it('keeps comments first, variables next, then sorted records', () => {
    const input = 'zeta.com, 1, DIRECT\n# header\nOWNERDOMAIN=a.com\nalpha.com, 2, RESELLER\nCONTACT=x@a.com'
    const { content } = sortCleanedOutput(input)
    expect(content.split('\n')).toEqual([
      '# header',
      'OWNERDOMAIN=a.com',
      'CONTACT=x@a.com',
      'alpha.com, 2, RESELLER',
      'zeta.com, 1, DIRECT',
    ])
  })

  it('carries line statuses along with their lines', () => {
    const { statuses } = sortCleanedOutput('b.com, 1, DIRECT\na.com, 1, DIRECT', ['error', 'corrected'])
    expect(statuses).toEqual(['corrected', 'error'])
  })

  it('breaks ties between two same-domain lines the same way JSON export must', () => {
    // Two records for the same domain: sortCleanedOutput (used for the
    // .txt download/output panel) sorts by the full line text, so ties on
    // domain are broken by whatever comes next (here, publisher ID).
    const { content } = sortCleanedOutput('google.com, pub-2, DIRECT\ngoogle.com, pub-1, DIRECT')
    expect(content.split('\n')).toEqual(['google.com, pub-1, DIRECT', 'google.com, pub-2, DIRECT'])
  })

  // Regression: validator.js keeps a malformed data line (too few fields) verbatim —
  // including any leading whitespace — so the user can see and fix it. Sorting by the
  // raw (untrimmed) line text put that whitespace before every real domain character,
  // jumping the broken line to the top of the list regardless of its actual content.
  it('sorts a malformed line with leading whitespace by its trimmed content', () => {
    const { content } = sortCleanedOutput('zebra.com, 1, DIRECT\n  bad-line\napple.com, 2, DIRECT')
    expect(content.split('\n')).toEqual(['apple.com, 2, DIRECT', '  bad-line', 'zebra.com, 1, DIRECT'])
  })
})

describe('sortRecordsForExport', () => {
  // Regression: records were previously sorted by domain alone, so two
  // same-domain records kept whatever order they happened to have in the
  // original file — disagreeing with sortCleanedOutput's full-line sort
  // (the test above) whenever that original order put the alphabetically
  // later publisher ID first, exactly like this case.
  it('matches sortCleanedOutput\'s tie-break order for same-domain records', () => {
    const records = [
      { domain: 'google.com', publisherId: 'pub-2', relationship: 'DIRECT', certId: '' },
      { domain: 'google.com', publisherId: 'pub-1', relationship: 'DIRECT', certId: '' },
    ]
    const sorted = sortRecordsForExport(records)
    expect(sorted.map(r => r.publisherId)).toEqual(['pub-1', 'pub-2'])
  })

  it('does not mutate the input array', () => {
    const records = [{ domain: 'b.com', publisherId: '1', relationship: 'DIRECT', certId: '' }]
    const original = [...records]
    sortRecordsForExport(records)
    expect(records).toEqual(original)
  })

  // Regression: validator.js's dedup key (recordKey) does not include
  // extensionData, so two records sharing domain+publisherId+relationship+
  // certId but with different trailing `;`-extension data both survive as
  // distinct records. Without comparing `extensions` too, this tie fell
  // back to original file order — disagreeing with sortCleanedOutput's
  // full-line sort whenever that order put the alphabetically later
  // extension first, exactly like this case.
  it('breaks ties on identical domain/publisherId/relationship/certId by extensions', () => {
    const records = [
      { domain: 'google.com', publisherId: 'pub-1', relationship: 'DIRECT', certId: 'abc', extensions: ';tag=2' },
      { domain: 'google.com', publisherId: 'pub-1', relationship: 'DIRECT', certId: 'abc', extensions: ';tag=1' },
    ]
    const sorted = sortRecordsForExport(records)
    expect(sorted.map(r => r.extensions)).toEqual([';tag=1', ';tag=2'])
  })
})

describe('applyAllFixes', () => {
  const fix = (lineNumber, original, to) => ({ lineNumber, original, suggestion: `Change to: ${to}` })

  it('applies every Change to: fix in one pass', () => {
    const r = applyAllFixes('a\nb\nc', [fix(1, 'a', 'A'), fix(3, 'c', 'C')])
    expect(r).toEqual({ content: 'A\nb\nC', applied: 2 })
  })

  it('skips a fix whose line no longer matches what the issue saw', () => {
    const r = applyAllFixes('a\nchanged\nc', [fix(2, 'b', 'B'), fix(3, 'c', 'C')])
    expect(r).toEqual({ content: 'a\nchanged\nC', applied: 1 })
  })

  it('lets the first issue win when two point at the same line', () => {
    const r = applyAllFixes('a', [fix(1, 'a', 'first'), fix(1, 'a', 'second')])
    expect(r).toEqual({ content: 'first', applied: 1 })
  })

  it('ignores issues without a fix and out-of-range line numbers', () => {
    const issues = [{ lineNumber: 1, original: 'a', suggestion: 'Remove this line' }, fix(0, 'a', 'X'), fix(9, 'a', 'X')]
    expect(applyAllFixes('a', issues)).toEqual({ content: 'a', applied: 0 })
  })

  it('with a validator, fixes both a mistyped domain and stray cert characters on one line', () => {
    const content = 'penx.com, pub-1, DIRECT, -6a698e2ec38604c6'
    const once = applyAllFixes(content, validateAdsTxt(content).issues)
    expect(once.content).toBe('openx.com, pub-1, DIRECT, -6a698e2ec38604c6')
    const full = applyAllFixes(content, validateAdsTxt(content).issues, validateAdsTxt)
    expect(full).toEqual({ content: 'openx.com, pub-1, DIRECT, 6a698e2ec38604c6', applied: 2 })
  })

  it('fixes land in a CR-only file once its line endings are normalized', () => {
    const content = normalizeLineEndings('google.com, pub-1, indirect\rcontextweb.com, 1, DIRECT\r\nopenx.com, 2, DIRECT')
    expect(content).toBe('google.com, pub-1, indirect\ncontextweb.com, 1, DIRECT\nopenx.com, 2, DIRECT')
    const r = applyAllFixes(content, validateAdsTxt(content).issues, validateAdsTxt)
    expect(r.applied).toBeGreaterThan(0)
    expect(r.content.split('\n')[0]).toMatch(/^google\.com, pub-1, RESELLER/)
  })

  it('applies a fix to a line with an NBSP inside, which issue.original no longer has', () => {
    const content = 'exa\u00a0mple.com, pub-1, indirect'
    const r = applyAllFixes(content, validateAdsTxt(content).issues)
    expect(r).toEqual({ content: 'example.com, pub-1, RESELLER', applied: 1 })
  })

  it('fixLineFor returns null without a Change to: suggestion', () => {
    expect(fixLineFor({ suggestion: 'Check the domain' })).toBeNull()
    expect(fixLineFor({ suggestion: 'Change to: x, y, DIRECT' })).toBe('x, y, DIRECT')
  })
})

describe('removeIssueLine', () => {
  it('removes the line the issue points at', () => {
    expect(removeIssueLine('a\nbad\nc', { lineNumber: 2, original: 'bad' })).toBe('a\nc')
  })

  it('returns null when the line changed since validation', () => {
    expect(removeIssueLine('a\nother\nc', { lineNumber: 2, original: 'bad' })).toBeNull()
    expect(removeIssueLine('a', { lineNumber: 5, original: 'a' })).toBeNull()
    expect(removeIssueLine('a', { lineNumber: 0, original: 'a' })).toBeNull()
  })
})

describe('summarizeByNetwork', () => {
  const rec = (domain, relationship, certId = null) => ({ domain, relationship, certId })

  it('groups by domain with direct/reseller counts, cert flag and known name, sorted by total', () => {
    const rows = summarizeByNetwork(
      [rec('google.com', 'DIRECT', 'f08c47fec0942fa0'), rec('x.com', 'RESELLER'), rec('Google.com', 'RESELLER'), rec('a.com', 'DIRECT')],
      [{ domain: 'google.com', name: 'Google' }]
    )
    expect(rows).toEqual([
      { domain: 'google.com', networkName: 'Google', direct: 1, reseller: 1, total: 2, hasCert: true },
      { domain: 'a.com', networkName: null, direct: 1, reseller: 0, total: 1, hasCert: false },
      { domain: 'x.com', networkName: null, direct: 0, reseller: 1, total: 1, hasCert: false },
    ])
  })
})

describe('hasHighResellerRatio', () => {
  const many = (direct, reseller) => [
    ...Array.from({ length: direct }, () => ({ relationship: 'DIRECT' })),
    ...Array.from({ length: reseller }, () => ({ relationship: 'RESELLER' })),
  ]

  it('flags files of 20+ records that are over 85% RESELLER', () => {
    expect(hasHighResellerRatio(many(2, 18))).toBe(true)
    expect(hasHighResellerRatio(many(3, 17))).toBe(false)
  })

  it('ignores small files', () => {
    expect(hasHighResellerRatio(many(0, 19))).toBe(false)
  })
})
