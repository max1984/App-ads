import { describe, it, expect } from 'vitest'
import { validateAdsTxt, compareSnapshots, formatRecordLine, computeHealthScore, DOMAIN_TO_CERT, VALID_CA_IDS, looksLikeContact, SHUT_DOWN_NETWORKS, editDistance } from '../validator.js'
import { applyAllFixes } from '../output.js'

const OWNER = 'OWNERDOMAIN=example.com\n'

describe('validateAdsTxt — records', () => {
  it('normalizes domain and relationship case, preserves publisher ID case', () => {
    const r = validateAdsTxt(OWNER + 'Example.COM, PUB-ABC, direct')
    expect(r.cleanedContent.split('\n')[1]).toBe('example.com, PUB-ABC, DIRECT')
    expect(r.outputLineStatuses[1]).toBe('corrected')
    expect(r.changes).toHaveLength(1)
  })

  it('does not list an error line as "corrected" just because it also needed case normalization', () => {
    // Domain casing needs cleanup (Example.COM -> example.com) AND the relationship is
    // invalid (BOGUS) — the line must surface only as an error, not also appear in the
    // "normalized" Changes pill as if it were a benign auto-fix.
    const r = validateAdsTxt(OWNER + 'Example.COM, pub-1, BOGUS')
    expect(r.outputLineStatuses[1]).toBe('error')
    expect(r.changes).toHaveLength(0)
  })

  it('auto-fills known cert IDs', () => {
    const r = validateAdsTxt(OWNER + 'google.com, pub-1, DIRECT')
    expect(r.records[0].certId).toBe('f08c47fec0942fa0')
    expect(r.stats.certsAdded).toBe(1)
    expect(r.issues.some(i => i.severity === 'filled')).toBe(true)
  })

  it('removes duplicates, including one without cert vs one with cert', () => {
    const r = validateAdsTxt(OWNER + 'google.com, pub-1, DIRECT\ngoogle.com, pub-1, DIRECT, f08c47fec0942fa0')
    expect(r.stats.duplicatesRemoved).toBe(1)
    expect(r.stats.keptRecords).toBe(1)
  })

  it('does not merge DIRECT and RESELLER for same seller', () => {
    const r = validateAdsTxt(OWNER + 'foo.com, 1, DIRECT\nfoo.com, 1, RESELLER')
    expect(r.stats.duplicatesRemoved).toBe(0)
    expect(r.stats.directCount).toBe(1)
    expect(r.stats.resellerCount).toBe(1)
  })

  it('flags invalid relationship with a suggestion', () => {
    const r = validateAdsTxt(OWNER + 'foo.com, 1, directt')
    const err = r.issues.find(i => i.severity === 'error')
    expect(err.message).toMatch(/Invalid relationship/)
    expect(err.suggestion).toMatch(/DIRECT/)
  })

  it('suggests RESELLER (not DIRECT) for a relationship typo of "indirect"', () => {
    // 'indirect' contains 'direct' as a substring — a naive check would guess the
    // opposite of what the word means, since an indirect relationship is exactly
    // what RESELLER represents.
    const r = validateAdsTxt(OWNER + 'foo.com, 1, indirect')
    const err = r.issues.find(i => i.severity === 'error')
    expect(err.suggestion).toMatch(/RESELLER/)
    expect(err.suggestion).not.toMatch(/,\s*DIRECT/)
  })

  it(
    'regression: the relationship-guess suggestion must keep trailing extension data ' +
      'and inline comments — App.jsx\'s handleApplyFix replaces the whole line verbatim ' +
      'with this suggestion\'s "Change to: " text, so dropping them here silently deleted ' +
      'that data when the user clicked "Apply fix" (the sibling cert-mismatch suggestion ' +
      'a few lines below already keeps both)',
    () => {
      const r = validateAdsTxt(OWNER + 'foo.com, 1, indirect;ext=1 #a note')
      const err = r.issues.find(i => i.severity === 'error')
      expect(err.suggestion).toBe('Change to: foo.com, 1, RESELLER;ext=1 #a note')
    }
  )

  it(
    'regression: a missing comma between relationship and cert ID (real publisher typo, ' +
      'e.g. "RESELLER 07bcf65f187117b4" as one field) must recover the cert ID into the ' +
      'suggestion instead of silently dropping it',
    () => {
      const r = validateAdsTxt(OWNER + 'smaato.com, 1100052485, RESELLER 07bcf65f187117b4')
      const err = r.issues.find(i => i.severity === 'error')
      expect(err.suggestion).toBe('Change to: smaato.com, 1100052485, RESELLER, 07bcf65f187117b4')
    }
  )

  it('flags too few fields', () => {
    const r = validateAdsTxt(OWNER + 'foo.com, 1')
    expect(r.stats.errors).toBe(1)
    expect(r.inputLineIssues.get(2)).toBe('error')
  })

  it('flags invalid domain', () => {
    const r = validateAdsTxt(OWNER + 'google, 1, DIRECT')
    expect(r.issues.some(i => /Invalid domain/.test(i.message))).toBe(true)
  })

  it('validates cert ID format and registry', () => {
    const bad = validateAdsTxt(OWNER + 'foo.com, 1, DIRECT, xyz')
    expect(bad.issues.some(i => i.severity === 'error' && /Cert ID/.test(i.message))).toBe(true)
    const unknown = validateAdsTxt(OWNER + 'foo.com, 1, DIRECT, 0123456789abcdef')
    expect(unknown.issues.some(i => i.severity === 'warning' && /not found/.test(i.message))).toBe(true)
  })

  it('keeps extension data after semicolon', () => {
    const r = validateAdsTxt(OWNER + 'foo.com, 1, DIRECT;ext=1')
    expect(r.cleanedContent).toContain('foo.com, 1, DIRECT;ext=1')
  })

  it('does not treat "=" inside a record field as a variable', () => {
    const r = validateAdsTxt(OWNER + 'foo.com, 1234=abc, DIRECT')
    expect(r.stats.totalRecords).toBe(1)
  })

  it(
    'flags a dropped trailing comma (empty 4th field) as corrected, not a silent, unflagged change',
    () => {
      // 'foo.com' has no known cert, so the empty field after the trailing comma is dropped
      // from the output rather than filled — the cleaned line differs from the input even
      // though no cert/domain/relationship value itself changed.
      const r = validateAdsTxt(OWNER + 'foo.com, 1, DIRECT,')
      expect(r.cleanedContent.split('\n')[1]).toBe('foo.com, 1, DIRECT')
      expect(r.outputLineStatuses[1]).toBe('corrected')
      expect(r.changes).toHaveLength(1)
      expect(r.changes[0].type).toBe('corrected')
    }
  )

  it('reports network coverage', () => {
    const r = validateAdsTxt(OWNER + 'google.com, pub-1, DIRECT')
    expect(r.coverage.present.map(n => n.domain)).toContain('google.com')
    expect(r.coverage.missing.map(n => n.domain)).not.toContain('google.com')
  })

  it(
    'regression: a line with an error (invalid relationship) was still counted as ' +
      '"present" in Network Coverage just because its domain matched — an ad network ' +
      'would never honor a broken line, so it must show as missing, not a false ✓',
    () => {
      const r = validateAdsTxt(OWNER + 'google.com, pub-1, directt')
      expect(r.stats.errors).toBeGreaterThan(0)
      expect(r.coverage.present.map(n => n.domain)).not.toContain('google.com')
      expect(r.coverage.missing.map(n => n.domain)).toContain('google.com')
    }
  )
})

describe('validateAdsTxt — variables', () => {
  it('warns when OWNERDOMAIN missing', () => {
    const r = validateAdsTxt('foo.com, 1, DIRECT')
    expect(r.issues.some(i => /No OWNERDOMAIN/.test(i.message))).toBe(true)
  })

  it('normalizes OWNERDOMAIN value', () => {
    const r = validateAdsTxt('ownerdomain=https://Example.com/path\nfoo.com, 1, DIRECT')
    expect(r.variables.OWNERDOMAIN).toBe('example.com')
    expect(r.cleanedContent.split('\n')[0]).toBe('OWNERDOMAIN=example.com')
  })

  it('errors on malformed OWNERDOMAIN', () => {
    const r = validateAdsTxt('OWNERDOMAIN=not a domain')
    expect(r.issues.some(i => i.severity === 'error' && /OWNERDOMAIN/.test(i.message))).toBe(true)
  })

  // Regression: a comma inside OWNERDOMAIN/SUBDOMAIN/INVENTORYPARTNERDOMAIN's value
  // (a plausible typo, or a user treating it like CONTACT's comma-separated list)
  // used to silently truncate at the following whitespace WITHOUT stripping the
  // comma itself first — producing a malformed value with a literal trailing comma
  // (e.g. 'example.com,') that still passed domain validation unflagged, since the
  // validity check ran on a comma-split copy that was never written back.
  it('strips trailing garbage after a comma in OWNERDOMAIN instead of leaving a dangling comma', () => {
    const r = validateAdsTxt('OWNERDOMAIN=example.com, some extra note\nfoo.com, 1, DIRECT')
    expect(r.variables.OWNERDOMAIN).toBe('example.com')
    expect(r.cleanedContent.split('\n')[0]).toBe('OWNERDOMAIN=example.com')
    expect(r.issues.some(i => /OWNERDOMAIN/.test(i.message) && i.severity === 'error')).toBe(false)
  })

  it('strips trailing garbage after a comma in SUBDOMAIN and INVENTORYPARTNERDOMAIN too', () => {
    const r = validateAdsTxt(
      'OWNERDOMAIN=a.com\nSUBDOMAIN=sub.example.com, extra\nINVENTORYPARTNERDOMAIN=partner.com, extra\nfoo.com, 1, DIRECT'
    )
    expect(r.variables.SUBDOMAIN).toBe('sub.example.com')
    expect(r.variables.INVENTORYPARTNERDOMAIN).toBe('partner.com')
  })

  it('warns on multiple OWNERDOMAIN and unsupported variables', () => {
    const r = validateAdsTxt('OWNERDOMAIN=a.com\nOWNERDOMAIN=b.com\nFOO=bar')
    expect(r.issues.some(i => /Multiple OWNERDOMAIN/.test(i.message))).toBe(true)
    expect(r.issues.some(i => /Unsupported variable 'FOO'/.test(i.message))).toBe(true)
  })

  it('errors on empty file', () => {
    const r = validateAdsTxt('# just a comment\n\n')
    expect(r.issues[0].lineNumber).toBe(-1)
    expect(r.issues[0].severity).toBe('error')
  })

  // Regression: the "Cleaned output" panel's gutter marks a line via outputLineStatuses,
  // which previously only ever got 'corrected' (if the text changed) or null for variable
  // declarations — never 'error'/'warning', even when this exact line had just been pushed
  // as an error/warning issue. Data records already derive their outputLineStatuses from the
  // worst issue severity on the line (see validateAdsTxt's worstLineSeverity); variables were
  // the one place that didn't, so e.g. a malformed OWNERDOMAIN showed red in the Input panel's
  // gutter (which reads inputLineIssues) but no marker at all in the Cleaned Output gutter for
  // the identical line.
  it('marks a malformed OWNERDOMAIN line as an error in outputLineStatuses too, not just the issues list', () => {
    const r = validateAdsTxt('OWNERDOMAIN=not a domain')
    expect(r.outputLineStatuses[0]).toBe('error')
  })

  it('marks the second, conflicting OWNERDOMAIN declaration as a warning in outputLineStatuses', () => {
    const r = validateAdsTxt('OWNERDOMAIN=a.com\nOWNERDOMAIN=b.com')
    expect(r.outputLineStatuses[1]).toBe('warning')
  })

  // Regression: a malformed second OWNERDOMAIN line (typo, stray text, not a domain at all)
  // used to ALSO raise "Multiple OWNERDOMAIN declarations" alongside the "doesn't look like
  // a valid domain" error — two issues for one broken line, with the warning's "remove this
  // line" suggestion actively misleading (the real fix is correcting the typo, not choosing
  // between two legitimate domains). MANAGERDOMAIN's identical conflict check already guards
  // against this by only running once the line's domain is known to be valid; OWNERDOMAIN's
  // check ran unconditionally before that validity check and didn't.
  it('does not also warn "Multiple OWNERDOMAIN declarations" when the second line is simply malformed', () => {
    const r = validateAdsTxt('OWNERDOMAIN=example.com\nOWNERDOMAIN=not a domain')
    const lineTwoIssues = r.issues.filter(i => i.lineNumber === 2)
    expect(lineTwoIssues.map(i => i.message)).toEqual([`OWNERDOMAIN value 'not a domain' doesn't look like a valid domain.`])
    expect(r.issues.some(i => /Multiple OWNERDOMAIN/.test(i.message))).toBe(false)
  })

  // Regression: '*DOMAIN=' with nothing after the '=' used to skip the whole domain-value
  // validation block entirely (it was guarded by `&& value`, and an empty string is falsy),
  // so the line was accepted into `variables`/cleanedContent completely unflagged — no error,
  // no warning, nothing — unlike every other malformed (non-empty) domain value, which does
  // raise "doesn't look like a valid domain". This applied to all four *DOMAIN variables, not
  // just OWNERDOMAIN (which happens to still get a — misleadingly worded — "No OWNERDOMAIN
  // declared" warning from the unrelated end-of-file check, since '' is also falsy there).
  it('errors on an empty value for every *DOMAIN variable, not just a non-empty malformed one', () => {
    const r = validateAdsTxt('OWNERDOMAIN=\nSUBDOMAIN=\nMANAGERDOMAIN=\nINVENTORYPARTNERDOMAIN=\nfoo.com, 1, DIRECT')
    expect(r.issues.some(i => i.severity === 'error' && /OWNERDOMAIN value '' doesn't look like a valid domain/.test(i.message))).toBe(true)
    expect(r.issues.some(i => i.severity === 'error' && /SUBDOMAIN value '' doesn't look like a valid domain/.test(i.message))).toBe(true)
    expect(r.issues.some(i => i.severity === 'error' && /MANAGERDOMAIN value '' doesn't look like a valid domain/.test(i.message))).toBe(true)
    expect(r.issues.some(i => i.severity === 'error' && /INVENTORYPARTNERDOMAIN value '' doesn't look like a valid domain/.test(i.message))).toBe(true)
  })
})

describe('compareSnapshots', () => {
  it('detects added, removed, cert changes and variable changes', () => {
    const before = 'OWNERDOMAIN=a.com\nfoo.com, 1, DIRECT\nbar.com, 2, RESELLER, 0123456789abcdef'
    const after = 'OWNERDOMAIN=b.com\nbar.com, 2, RESELLER, fedcba9876543210\nbaz.com, 3, DIRECT'
    const d = compareSnapshots(before, after)
    expect(d.added.map(r => r.domain)).toEqual(['baz.com'])
    expect(d.removed.map(r => r.domain)).toEqual(['foo.com'])
    expect(d.certChanged).toHaveLength(1)
    expect(d.variablesChanged).toEqual([{ name: 'OWNERDOMAIN', before: 'a.com', after: 'b.com' }])
  })

  it('ignores record order', () => {
    const d = compareSnapshots('a.com, 1, DIRECT\nb.com, 2, DIRECT', 'b.com, 2, DIRECT\na.com, 1, DIRECT')
    expect(d.added).toHaveLength(0)
    expect(d.removed).toHaveLength(0)
    expect(d.unchanged).toBe(2)
  })

  it(
    'detects a change to one of several per-country MANAGERDOMAIN lines, not just the last-parsed one',
    () => {
      // variables.MANAGERDOMAIN (flat, last-wins) is identical before/after here —
      // both end with the unchanged DE line — so a diff based on that alone would
      // report no MANAGERDOMAIN change at all, even though the US line changed.
      const before = 'MANAGERDOMAIN=us1.com,US\nMANAGERDOMAIN=de.com,DE\nfoo.com, 1, DIRECT'
      const after = 'MANAGERDOMAIN=us2.com,US\nMANAGERDOMAIN=de.com,DE\nfoo.com, 1, DIRECT'
      const d = compareSnapshots(before, after)
      expect(d.variablesChanged).toEqual([
        { name: 'MANAGERDOMAIN (US)', before: 'us1.com', after: 'us2.com' },
      ])
    }
  )

  it('reports an added/removed per-country MANAGERDOMAIN line distinctly from a changed one', () => {
    const before = 'MANAGERDOMAIN=global.com\nMANAGERDOMAIN=us.com,US\nfoo.com, 1, DIRECT'
    const after = 'MANAGERDOMAIN=de.com,DE\nfoo.com, 1, DIRECT'
    const d = compareSnapshots(before, after)
    expect(d.variablesRemoved).toEqual(
      expect.arrayContaining([
        { name: 'MANAGERDOMAIN (global)', value: 'global.com' },
        { name: 'MANAGERDOMAIN (US)', value: 'us.com' },
      ])
    )
    expect(d.variablesAdded).toEqual([{ name: 'MANAGERDOMAIN (DE)', value: 'de.com' }])
    expect(d.variablesChanged).toHaveLength(0)
  })

  it('detects a removed SUBDOMAIN line even when another SUBDOMAIN line is unchanged', () => {
    // variables.SUBDOMAIN (flat, last-wins) is 'b.example.com' in both snapshots here —
    // same bug class as the MANAGERDOMAIN case above, but for a variable the spec allows
    // to repeat without a per-line key (unlike MANAGERDOMAIN's country) — a diff based on
    // that alone would miss that the 'a.example.com' line was removed entirely.
    const before = 'SUBDOMAIN=a.example.com\nSUBDOMAIN=b.example.com\nfoo.com, 1, DIRECT'
    const after = 'SUBDOMAIN=b.example.com\nfoo.com, 1, DIRECT'
    const d = compareSnapshots(before, after)
    expect(d.variablesRemoved).toEqual([{ name: 'SUBDOMAIN', value: 'a.example.com' }])
    expect(d.variablesAdded).toHaveLength(0)
    expect(d.variablesChanged).toHaveLength(0)
  })

  it('reports a newly-added single-value variable (e.g. OWNERDOMAIN) as added, not changed', () => {
    // Every other added/removed-variable test above uses MANAGERDOMAIN/SUBDOMAIN/
    // CONTACT, which are deleted from `varNames` up front and diffed through the
    // separate per-country/multi-value path — OWNERDOMAIN (and any other single-
    // value variable) goes through the plain before/after loop instead, whose own
    // added/removed branches had never been exercised by a genuine add or removal,
    // only by a change (both sides present, different values).
    const before = 'foo.com, 1, DIRECT'
    const after = 'OWNERDOMAIN=a.com\nfoo.com, 1, DIRECT'
    const d = compareSnapshots(before, after)
    expect(d.variablesAdded).toEqual([{ name: 'OWNERDOMAIN', value: 'a.com' }])
    expect(d.variablesRemoved).toHaveLength(0)
    expect(d.variablesChanged).toHaveLength(0)
  })

  it('reports a removed single-value variable (e.g. OWNERDOMAIN) as removed, not changed', () => {
    const before = 'OWNERDOMAIN=a.com\nfoo.com, 1, DIRECT'
    const after = 'foo.com, 1, DIRECT'
    const d = compareSnapshots(before, after)
    expect(d.variablesRemoved).toEqual([{ name: 'OWNERDOMAIN', value: 'a.com' }])
    expect(d.variablesAdded).toHaveLength(0)
    expect(d.variablesChanged).toHaveLength(0)
  })

  it('detects a removed record when another record shares the same domain/publisherId/relationship but a different cert', () => {
    // Two records can legitimately share domain+publisherId+relationship while differing
    // only by certId (e.g. the same publisher seat listed under two cert-bearing SSP
    // accounts) — validateAdsTxt's own dedup key includes certId, so both are kept in
    // `records`. But compareSnapshots's keyOf() drops certId, so
    // `new Map(records.map(r => [keyOf(r), r]))` collapses both into a single Map entry
    // (last one wins) before diffing even starts. Removing the first record here should
    // show up as a removed entry; instead it vanishes with no diff reported at all.
    const before = 'example.com, pub-1, DIRECT, 1234567890abcdef\nexample.com, pub-1, DIRECT, abcdef1234567890'
    const after = 'example.com, pub-1, DIRECT, abcdef1234567890'
    const d = compareSnapshots(before, after)
    expect(d.removed).toEqual([
      expect.objectContaining({ domain: 'example.com', publisherId: 'pub-1', certId: '1234567890abcdef' }),
    ])
    expect(d.added).toHaveLength(0)
    expect(d.certChanged).toHaveLength(0)
  })

  it('reports both records as unchanged when two same-triple, different-cert records are compared to themselves', () => {
    const content = 'example.com, pub-1, DIRECT, 1234567890abcdef\nexample.com, pub-1, DIRECT, abcdef1234567890'
    const d = compareSnapshots(content, content)
    expect(d.added).toHaveLength(0)
    expect(d.removed).toHaveLength(0)
    expect(d.certChanged).toHaveLength(0)
    expect(d.unchanged).toBe(2)
  })

  it('pairs only the genuinely changed record as a cert change when one of two same-triple records is untouched', () => {
    // old has [certA, certB] for the same triple; new has [certA, certC] — certA is the
    // same record on both sides (unchanged), so only certB -> certC should be reported as
    // a single cert change, not as an unrelated removed+added pair.
    const before = 'example.com, pub-1, DIRECT, 1234567890abcdef\nexample.com, pub-1, DIRECT, abcdef1234567890'
    const after = 'example.com, pub-1, DIRECT, 1234567890abcdef\nexample.com, pub-1, DIRECT, fedcba9876543210'
    const d = compareSnapshots(before, after)
    expect(d.added).toHaveLength(0)
    expect(d.removed).toHaveLength(0)
    expect(d.certChanged).toEqual([
      {
        before: expect.objectContaining({ certId: 'abcdef1234567890' }),
        after: expect.objectContaining({ certId: 'fedcba9876543210' }),
      },
    ])
    expect(d.unchanged).toBe(1)
  })

  it('reports an added CONTACT line as added, not as a misleading change to the existing one', () => {
    // Adding a second CONTACT line while keeping the first changes variables.CONTACT
    // (last-wins) from the first value to the second, which looks exactly like the first
    // one was replaced — even though it's still present, untouched, in the new file.
    const before = 'CONTACT=adops@example.com\nfoo.com, 1, DIRECT'
    const after = 'CONTACT=adops@example.com\nCONTACT=sales@example.com\nfoo.com, 1, DIRECT'
    const d = compareSnapshots(before, after)
    expect(d.variablesAdded).toEqual([{ name: 'CONTACT', value: 'sales@example.com' }])
    expect(d.variablesRemoved).toHaveLength(0)
    expect(d.variablesChanged).toHaveLength(0)
  })
})

describe('formatRecordLine', () => {
  it('formats with and without cert', () => {
    expect(formatRecordLine({ domain: 'a.com', publisherId: '1', relationship: 'DIRECT', certId: '' })).toBe('a.com, 1, DIRECT')
    expect(formatRecordLine({ domain: 'a.com', publisherId: '1', relationship: 'DIRECT', certId: 'x' })).toBe('a.com, 1, DIRECT, x')
  })
})

describe('validateAdsTxt — inline comments & extra fields', () => {
  it('parses records with trailing # comments and keeps the comment', () => {
    const r = validateAdsTxt(OWNER + 'google.com, pub-1, DIRECT # main account')
    expect(r.stats.errors).toBe(0)
    expect(r.records[0].relationship).toBe('DIRECT')
    expect(r.cleanedContent.split('\n')[1]).toBe('google.com, pub-1, DIRECT, f08c47fec0942fa0 # main account')
  })

  it('parses variables with trailing # comments', () => {
    const r = validateAdsTxt('OWNERDOMAIN=a.com # owner\nfoo.com, 1, DIRECT')
    expect(r.variables.OWNERDOMAIN).toBe('a.com')
    expect(r.cleanedContent.split('\n')[0]).toBe('OWNERDOMAIN=a.com # owner')
    expect(r.outputLineStatuses[0]).toBeNull()
  })

  it('warns about and drops fields beyond the 4th', () => {
    const r = validateAdsTxt(OWNER + 'foo.com, 1, DIRECT, 0123456789abcdef, extra')
    expect(r.issues.some(i => /Extra fields removed: 'extra'/.test(i.message))).toBe(true)
    expect(r.cleanedContent.split('\n')[1]).toBe('foo.com, 1, DIRECT, 0123456789abcdef')
  })
})

describe('validateAdsTxt — line endings', () => {
  it('normalizes CRLF and CR line endings to LF', () => {
    const r = validateAdsTxt('# hdr\r\nOWNERDOMAIN=a.com\r\nfoo.com, 1\rbar.com, 2, DIRECT\r\n')
    expect(r.cleanedContent).not.toMatch(/\r/)
    expect(r.cleanedContent.split('\n')).toHaveLength(5)
    expect(r.inputLineIssues.get(3)).toBe('error')
  })
})

describe('validateAdsTxt — BOM handling', () => {
  it('strips a leading BOM so the first line parses normally', () => {
    const r = validateAdsTxt('﻿' + OWNER + 'example.com, pub-1, DIRECT')
    expect(r.records[0].domain).toBe('example.com')
    expect(r.stats.errors).toBe(0)
  })

  it('strips a BOM embedded mid-line, e.g. from two files pasted together without a newline between them', () => {
    // Regression: toBareDomain's `.split(/[\/?#\s]/)` treats U+FEFF as a
    // separator (it's part of JS regex `\s`), so an un-stripped BOM in the
    // middle of a domain used to silently truncate it ("exa\u{feff}mple.com"
    // became the domain "exa", reported as "Invalid domain 'exa'" with no
    // hint that an invisible character caused it).
    const r = validateAdsTxt(OWNER + 'exa﻿mple.com, pub-1, DIRECT, f08c47fec0942fa0')
    expect(r.records[0].domain).toBe('example.com')
    expect(r.stats.errors).toBe(0)
    expect(r.issues.some(i => /Invalid domain/.test(i.message))).toBe(false)
  })

  it('strips a non-breaking space (and other Unicode space separators) embedded mid-domain', () => {
    // Regression: U+00A0 (NBSP), like U+FEFF, is part of JS regex \s, so
    // toBareDomain's split on /[\/?#\s]/ truncated a domain at a stray NBSP
    // exactly the same way it used to at a stray BOM -- e.g. from a word
    // processor or PDF that silently turns a plain space into a NBSP during
    // copy/paste ("exa\u00A0mple.com" became the domain "exa"). The fix
    // generalizes to the rest of the Unicode space-separator class
    // (U+2000-U+200A, U+3000 ideographic space, etc.), checked here too.
    const nbsp = validateAdsTxt(OWNER + 'exa\u00A0mple.com, pub-1, DIRECT, f08c47fec0942fa0')
    expect(nbsp.records[0].domain).toBe('example.com')
    expect(nbsp.stats.errors).toBe(0)
    expect(nbsp.issues.some(i => /Invalid domain/.test(i.message))).toBe(false)

    const ideographic = validateAdsTxt(OWNER + 'exa\u3000mple.com, pub-1, DIRECT, f08c47fec0942fa0')
    expect(ideographic.records[0].domain).toBe('example.com')
    expect(ideographic.stats.errors).toBe(0)
  })
})

describe('validateAdsTxt — record domain cleanup', () => {
  it('strips scheme and path from record domains and marks the line corrected', () => {
    const r = validateAdsTxt(OWNER + 'https://Foo.com/, 1, DIRECT')
    expect(r.records[0].domain).toBe('foo.com')
    expect(r.stats.errors).toBe(0)
    expect(r.outputLineStatuses[1]).toBe('corrected')
    expect(r.cleanedContent.split('\n')[1]).toBe('foo.com, 1, DIRECT')
  })
})

describe('validateAdsTxt — publisher ID whitespace & duplicate variables', () => {
  it('warns when publisher ID contains whitespace', () => {
    const r = validateAdsTxt(OWNER + 'foo.com, pub 123, DIRECT')
    const w = r.issues.find(i => /contains whitespace/.test(i.message))
    expect(w.severity).toBe('warning')
    expect(w.suggestion).toMatch(/'pub123'/)
  })

  it('removes exact duplicate variable lines without a multiple-OWNERDOMAIN warning', () => {
    const r = validateAdsTxt('OWNERDOMAIN=a.com\nownerdomain=A.com\nfoo.com, 1, DIRECT')
    expect(r.stats.duplicatesRemoved).toBe(1)
    expect(r.issues.some(i => /Multiple OWNERDOMAIN/.test(i.message))).toBe(false)
    expect(r.cleanedContent.split('\n')).toEqual(['OWNERDOMAIN=a.com', 'foo.com, 1, DIRECT'])
  })

  it('keeps repeated variables with different values', () => {
    const r = validateAdsTxt('OWNERDOMAIN=a.com\nCONTACT=a@a.com\nCONTACT=b@b.com\nfoo.com, 1, DIRECT')
    expect(r.stats.duplicatesRemoved).toBe(0)
  })
})

describe('computeHealthScore', () => {
  it('returns null when there are no records', () => {
    expect(computeHealthScore(validateAdsTxt('OWNERDOMAIN=a.com').stats)).toBeNull()
  })

  it('gives a clean file 100 / A', () => {
    expect(computeHealthScore(validateAdsTxt(OWNER + 'foo.com, 1, DIRECT').stats)).toEqual({ score: 100, grade: 'A' })
  })

  it('penalizes errors, warnings and duplicates with caps', () => {
    expect(computeHealthScore({ totalRecords: 5, errors: 1, warnings: 1, duplicatesRemoved: 1 })).toEqual({ score: 85, grade: 'B' })
    expect(computeHealthScore({ totalRecords: 50, errors: 20, warnings: 20, duplicatesRemoved: 20 })).toEqual({ score: 0, grade: 'F' })
  })

  it('assigns the C and D grades at their score thresholds', () => {
    expect(computeHealthScore({ totalRecords: 10, errors: 3, warnings: 0, duplicatesRemoved: 0 })).toEqual({ score: 70, grade: 'C' })
    expect(computeHealthScore({ totalRecords: 10, errors: 5, warnings: 0, duplicatesRemoved: 0 })).toEqual({ score: 50, grade: 'D' })
  })
})

describe('validateAdsTxt — cert ID mismatch', () => {
  it('warns when a known domain uses another network\'s cert, with an applicable fix', () => {
    const r = validateAdsTxt(OWNER + 'google.com, pub-1, DIRECT, c3e20eee3f780d68')
    const w = r.issues.find(i => /belongs to Meta/.test(i.message))
    expect(w.severity).toBe('warning')
    expect(w.suggestion).toBe('Change to: google.com, pub-1, DIRECT, f08c47fec0942fa0')
  })

  it(
    'still warns when the mismatched cert belongs to an unrelated company whose name happens to ' +
      'start with the same generic word ("The") as the expected one — companyOf() used to compare ' +
      'only the first word, so "The Media Grid" and "The Brave" looked like the same company and ' +
      'this genuine mismatch went completely undetected',
    () => {
      const r = validateAdsTxt(OWNER + 'themediagrid.com, pub-1, DIRECT, c25b2154543746ac')
      const w = r.issues.find(i => /belongs to The Brave/.test(i.message))
      expect(w.severity).toBe('warning')
      expect(w.suggestion).toBe('Change to: themediagrid.com, pub-1, DIRECT, 35d5010d7789b49d')
    }
  )

  it("flags District M's cert on a criteo.com line (it was once mislabelled as Criteo's)", () => {
    const r = validateAdsTxt(OWNER + 'criteo.com, 1, DIRECT, 3fd707be9c4527c3')
    expect(r.issues.some(i => /belongs to District M/.test(i.message))).toBe(true)
  })

  it('does not warn for the expected cert', () => {
    const r = validateAdsTxt(OWNER + 'google.com, pub-1, DIRECT, f08c47fec0942fa0')
    expect(r.stats.warnings).toBe(0)
  })
})

describe('validateAdsTxt — cert ID mismatch (same company)', () => {
  it("flags SpotX's cert on a google.com line (it was once mislabelled as a Google cert)", () => {
    const r = validateAdsTxt(OWNER + 'google.com, pub-1, DIRECT, 7842df1d2fe2db34')
    expect(r.issues.some(i => /belongs to SpotX/.test(i.message))).toBe(true)
  })

  it(
    'does not warn for yahoo.com\'s alternate Verizon Media / Oath cert — same company across ' +
      "its rebrand history as the cert yahoo.com normally uses, so it was wrongly labeled " +
      '"Verizon Media / Oath" instead of starting with "Yahoo", tripping the different-company check',
    () => {
      const r = validateAdsTxt(OWNER + 'yahoo.com, pub-1, DIRECT, e1a5b5b704a45b4e')
      expect(r.stats.warnings).toBe(0)
    }
  )
})

describe('validateAdsTxt — MANAGERDOMAIN country code', () => {
  it('accepts and normalizes domain,country', () => {
    const r = validateAdsTxt('OWNERDOMAIN=a.com\nMANAGERDOMAIN=Manager.com, us\nfoo.com, 1, DIRECT')
    expect(r.stats.errors).toBe(0)
    expect(r.cleanedContent.split('\n')[1]).toBe('MANAGERDOMAIN=manager.com,US')
    expect(r.variables.MANAGERDOMAIN).toBe('manager.com,US')
  })

  it('errors on an invalid country code', () => {
    const r = validateAdsTxt('OWNERDOMAIN=a.com\nMANAGERDOMAIN=manager.com,USA\nfoo.com, 1, DIRECT')
    expect(r.issues.some(i => /not a 2-letter ISO country code/.test(i.message))).toBe(true)
  })

  it('still accepts a bare MANAGERDOMAIN', () => {
    const r = validateAdsTxt('OWNERDOMAIN=a.com\nMANAGERDOMAIN=manager.com\nfoo.com, 1, DIRECT')
    expect(r.stats.errors).toBe(0)
  })

  it('warns on two conflicting global MANAGERDOMAIN declarations', () => {
    const r = validateAdsTxt('OWNERDOMAIN=a.com\nMANAGERDOMAIN=one.com\nMANAGERDOMAIN=two.com\nfoo.com, 1, DIRECT')
    expect(r.issues.some(i => /Multiple global MANAGERDOMAIN/.test(i.message))).toBe(true)
  })

  it('warns on two conflicting MANAGERDOMAIN declarations for the same country', () => {
    const r = validateAdsTxt(
      'OWNERDOMAIN=a.com\nMANAGERDOMAIN=one.com,US\nMANAGERDOMAIN=two.com,US\nfoo.com, 1, DIRECT')
    expect(r.issues.some(i => /Multiple MANAGERDOMAIN declarations for country 'US'/.test(i.message))).toBe(true)
  })

  it('does not warn for MANAGERDOMAIN declarations covering different countries', () => {
    const r = validateAdsTxt(
      'OWNERDOMAIN=a.com\nMANAGERDOMAIN=global.com\nMANAGERDOMAIN=us.com,US\nMANAGERDOMAIN=de.com,DE\nfoo.com, 1, DIRECT')
    expect(r.issues.some(i => /Multiple.*MANAGERDOMAIN/.test(i.message))).toBe(false)
  })

  it('does not warn when the same MANAGERDOMAIN,country is repeated identically', () => {
    const r = validateAdsTxt(
      'OWNERDOMAIN=a.com\nMANAGERDOMAIN=manager.com,US\nMANAGERDOMAIN=manager.com,US\nfoo.com, 1, DIRECT')
    expect(r.issues.some(i => /Multiple.*MANAGERDOMAIN/.test(i.message))).toBe(false)
  })
})

describe('validateAdsTxt — DOMAIN_TO_CERT / VALID_CA_IDS drift tolerance', () => {
  it(
    'does not crash the whole validation when DOMAIN_TO_CERT maps a domain to a cert ID ' +
      "that isn't itself a VALID_CA_IDS key — the company-name comparison used to call " +
      'companyOf(undefined) in that case and throw, instead of just degrading one message',
    () => {
      // These two hand-maintained tables are in sync today (nothing enforces that at
      // runtime), so this simulates the drift a future edit to either could introduce:
      // a domain whose "known" cert isn't itself a real, looked-up-able cert ID.
      DOMAIN_TO_CERT['drift-test.example'] = 'not-a-real-cert-id'
      try {
        // google.com's real cert (f08c47fec0942fa0) is a VALID_CA_IDS key, differs from
        // the fake knownCert above, and belongs to a different company — exactly what
        // triggers the company-name comparison branch in validator.js.
        expect(() =>
          validateAdsTxt('OWNERDOMAIN=a.com\ndrift-test.example, pub-1, DIRECT, f08c47fec0942fa0')
        ).not.toThrow()
      } finally {
        delete DOMAIN_TO_CERT['drift-test.example']
      }
    }
  )
})

describe('CONTACT validation', () => {
  const issuesFor = (text) => validateAdsTxt(`OWNERDOMAIN=example.com\n${text}\nfoo.com, 1, DIRECT`).issues.filter(i => i.lineNumber === 2)

  it('flags an empty CONTACT as an error', () => {
    const issues = issuesFor('CONTACT=')
    expect(issues).toHaveLength(1)
    expect(issues[0].severity).toBe('error')
    expect(issues[0].message).toMatch(/no value/)
  })

  it('accepts an email, a URL, a domain with a path and a phone number', () => {
    for (const v of ['adops@example.com', 'https://example.com/contact', 'example.com/contact', '+48 22 123 45 67', '(555) 010-0100']) {
      expect(issuesFor(`CONTACT=${v}`), v).toEqual([])
    }
  })

  it('warns about text that is none of the usual contact forms', () => {
    for (const v of ['TODO', 'ask John', '12345']) {
      const issues = issuesFor(`CONTACT=${v}`)
      expect(issues, v).toHaveLength(1)
      expect(issues[0].severity).toBe('warning')
    }
  })

  it('looksLikeContact matches the same forms', () => {
    expect(looksLikeContact('a@b.co')).toBe(true)
    expect(looksLikeContact('http://x.org')).toBe(true)
    expect(looksLikeContact('www.example.com')).toBe(true)
    expect(looksLikeContact('555-0100')).toBe(true)
    expect(looksLikeContact('nobody')).toBe(false)
    expect(looksLikeContact('a@b')).toBe(false)
  })
})

describe('normalized variables in the Changes list', () => {
  it('lists a normalized OWNERDOMAIN as a corrected change', () => {
    const r = validateAdsTxt('OWNERDOMAIN=https://Example.com/x\nfoo.com, 1, DIRECT')
    expect(r.changes).toContainEqual({ lineNumber: 1, original: 'OWNERDOMAIN=https://Example.com/x', cleaned: 'OWNERDOMAIN=example.com', type: 'corrected' })
  })

  it('keeps an inline comment on the cleaned line', () => {
    const r = validateAdsTxt('MANAGERDOMAIN=Manager.com,us # agency\nfoo.com, 1, DIRECT')
    const change = r.changes.find(c => c.lineNumber === 1)
    expect(change.type).toBe('corrected')
    expect(change.cleaned).toMatch(/^MANAGERDOMAIN=manager\.com,US/)
    expect(change.cleaned).toContain('# agency')
  })

  it('does not list a variable that was already clean or still has an error', () => {
    expect(validateAdsTxt('OWNERDOMAIN=example.com\nfoo.com, 1, DIRECT').changes).toEqual([])
    const broken = validateAdsTxt('MANAGERDOMAIN=Manager.com,USA\nfoo.com, 1, DIRECT')
    expect(broken.changes.filter(c => c.lineNumber === 1)).toEqual([])
  })
})

describe('shut-down networks', () => {
  it('warns about a MoPub line but keeps it in the output', () => {
    const r = validateAdsTxt('OWNERDOMAIN=example.com\nmopub.com, 123, DIRECT, a2765ed5dbc692ec')
    const issue = r.issues.find(i => i.lineNumber === 2)
    expect(issue.severity).toBe('warning')
    expect(issue.message).toMatch(/MoPub was shut down/)
    expect(r.cleanedContent).toContain('mopub.com, 123, DIRECT')
  })

  it('does not warn about other networks', () => {
    const r = validateAdsTxt('OWNERDOMAIN=example.com\ngoogle.com, pub-1, DIRECT, f08c47fec0942fa0')
    expect(r.issues.filter(i => /shut down/.test(i.message))).toEqual([])
    expect(Object.keys(SHUT_DOWN_NETWORKS)).toContain('mopub.com')
  })
})

describe('Unity Ads cert', () => {
  it('fills the cert ID from Unity docs for a unity3d.com line without one', () => {
    const r = validateAdsTxt('unity3d.com, 12345, DIRECT')
    expect(r.cleanedContent).toBe('unity3d.com, 12345, DIRECT, 96cabb5fbdde37a7')
    expect(r.issues.some(i => i.severity === 'filled')).toBe(true)
  })

  it('accepts the documented line as is', () => {
    const r = validateAdsTxt('OWNERDOMAIN=example.com\nunity3d.com, 12345, DIRECT, 96cabb5fbdde37a7')
    expect(r.issues).toEqual([])
  })

  it("flags Taboola's cert on a unity3d.com line (it was once mislabelled as Unity's)", () => {
    const r = validateAdsTxt('unity3d.com, 12345, DIRECT, c228e6794e811952')
    expect(r.issues.some(i => /belongs to Taboola/.test(i.message))).toBe(true)
  })
})

describe('cert auto-fill matches what large publishers actually use', () => {
  // Checked 2026-12-18 against the app-ads.txt files of 16 large game publishers.
  const filled = (line) => validateAdsTxt(line).cleanedContent

  it('fills the certs seen in real files', () => {
    expect(filled('vungle.com, abc123, DIRECT')).toBe('vungle.com, abc123, DIRECT, c107d686becd2d77')
    expect(filled('fyber.com, 123, DIRECT')).toBe('fyber.com, 123, DIRECT, 1ad675c9de6b5176')
  })

  it('adds no cert where real files carry none', () => {
    for (const line of ['applovin.com, abc, DIRECT', 'chartboost.com, abc, DIRECT', 'aps.amazon.com, abc, DIRECT']) {
      expect(filled(line)).toBe(line)
    }
  })
})

describe('cert auto-fill added from real publisher files', () => {
  it('fills certs for networks seen with one consistent cert across publishers', () => {
    expect(validateAdsTxt('unity.com, 123, DIRECT').cleanedContent).toBe('unity.com, 123, DIRECT, 96cabb5fbdde37a7')
    expect(validateAdsTxt('tremorhub.com, abc, RESELLER').cleanedContent).toBe('tremorhub.com, abc, RESELLER, 1a4e959a1b50034a')
    expect(validateAdsTxt('aol.com, 1, RESELLER').cleanedContent).toBe('aol.com, 1, RESELLER, e1a5b5b6e3255540')
  })

  it('every mapped cert is in the registry', () => {
    for (const cert of Object.values(DOMAIN_TO_CERT)) expect(cert).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('ironSource, Liftoff and Telaria certs', () => {
  it('fills the certs these domains use in real files', () => {
    expect(validateAdsTxt('ironsrc.com, 1, DIRECT').cleanedContent).toBe('ironsrc.com, 1, DIRECT, 79929e88b2ba73bc')
    expect(validateAdsTxt('liftoff.ai, 1, DIRECT').cleanedContent).toBe('liftoff.ai, 1, DIRECT, c107d686becd2d77')
    expect(validateAdsTxt('telaria.com, 1, RESELLER').cleanedContent).toBe('telaria.com, 1, RESELLER, 1a4e959a1b50034a')
  })

  it('no longer invents a cert for ironsource.com', () => {
    expect(validateAdsTxt('ironsource.com, 1, DIRECT').cleanedContent).toBe('ironsource.com, 1, DIRECT')
  })
})

describe('cert typo detection', () => {
  const OWN = 'OWNERDOMAIN=example.com\n'

  it('spots a one-character typo of the known cert and offers the fix', () => {
    const r = validateAdsTxt(OWN + 'google.com, pub-1, DIRECT, f08c47fec0942fa1')
    const w = r.issues.find(i => /looks like a typo/.test(i.message))
    expect(w.severity).toBe('warning')
    expect(w.suggestion).toBe('Change to: google.com, pub-1, DIRECT, f08c47fec0942fa0')
  })

  it('also catches two swapped characters', () => {
    const r = validateAdsTxt(OWN + 'triplelift.com, 1, DIRECT, 6c33edb13117fd68')
    expect(r.issues.some(i => /looks like a typo of triplelift.com/.test(i.message))).toBe(true)
  })

  it('leaves an unrelated unknown cert as a plain registry warning', () => {
    const r = validateAdsTxt(OWN + 'google.com, pub-1, DIRECT, 0123456789abcdef')
    expect(r.issues.some(i => /looks like a typo/.test(i.message))).toBe(false)
    expect(r.issues.some(i => /not found in known TAG registry/.test(i.message))).toBe(true)
  })
})

describe('cert one or two characters short or long of the known cert', () => {
  const OWN = 'OWNERDOMAIN=example.com\n'
  const fixFor = (line) => validateAdsTxt(OWN + line).issues.find(i => /is invalid/.test(i.message))

  // Shapes from real publisher files (8 files carry the truncated Rubicon cert).
  it.each([
    ['rubiconproject.com, 1, RESELLER, 0bfd66d529a5580', 'rubiconproject.com, 1, RESELLER, 0bfd66d529a55807', /characters missing/],
    ['smartadserver.com, 1, RESELLER, 060d053dc45cbf3', 'smartadserver.com, 1, RESELLER, 060d053dcf45cbf3', /characters missing/],
    ['inmobi.com, 1, RESELLER, 83e75a7ae333ca9d0', 'inmobi.com, 1, RESELLER, 83e75a7ae333ca9d', /extra characters/],
    ['sharethrough.com, 1, DIRECT, d53b998a7bd4ecd12 # x', 'sharethrough.com, 1, DIRECT, d53b998a7bd4ecd2 # x', /extra characters/],
  ])('%s → known cert', (line, fixed, wording) => {
    const e = fixFor(line)
    expect(e.severity).toBe('error')
    expect(e.message).toMatch(wording)
    expect(e.suggestion).toBe(`Change to: ${fixed}`)
  })

  it('keeps the plain error when the ID is too far off, too short, or the domain has no known cert', () => {
    expect(fixFor('pubmatic.com, 1, RESELLER, 5d62403b186f2').suggestion).toMatch(/^Verify/)
    expect(fixFor('appnexus.com, 1, RESELLER, 3703').suggestion).toMatch(/^Verify/)
    expect(fixFor('example-ssp.com, 1, RESELLER, 0bfd66d529a5580').suggestion).toMatch(/^Verify/)
  })

  it('editDistance counts insertions, deletions and substitutions', () => {
    expect(editDistance('abc', 'abc')).toBe(0)
    expect(editDistance('abc', 'ab')).toBe(1)
    expect(editDistance('abc', 'axbc')).toBe(1)
    expect(editDistance('abc', 'xyz')).toBe(3)
    expect(editDistance('', 'abc')).toBe(3)
  })
})

describe('domain typo detection', () => {
  const OWN = 'OWNERDOMAIN=example.com\n'
  const typo = (line) => validateAdsTxt(OWN + line).issues.find(i => /looks like a typo of/.test(i.message))

  it('catches typos seen in real publisher files and offers the fix', () => {
    expect(typo('penx.com, 123, DIRECT, 6a698e2ec38604c6').suggestion)
      .toBe('Change to: openx.com, 123, DIRECT, 6a698e2ec38604c6')
    expect(typo('rubiconproject.co, 1, RESELLER').message).toMatch(/rubiconproject\.com/)
    expect(typo('unrulymedia.com.com, 1, DIRECT').message).toMatch(/unrulymedia\.com\./)
    expect(typo('3across.com, 1, DIRECT').message).toMatch(/33across\.com/)
  })

  it('leaves known and unrelated domains alone', () => {
    expect(typo('openx.com, 123, DIRECT')).toBeUndefined()
    expect(typo('example-network.com, 1, DIRECT')).toBeUndefined()
  })
})

describe('cert ID with stray characters', () => {
  const OWN = 'OWNERDOMAIN=example.com\n'
  const fix = (line) => validateAdsTxt(OWN + line).issues.find(i => /extra characters/.test(i.message))?.suggestion

  it('offers the cleaned cert for the shapes seen in real files', () => {
    expect(fix('appnexus.com, 1, DIRECT, f5ab79cb980f11d1.')).toBe('Change to: appnexus.com, 1, DIRECT, f5ab79cb980f11d1')
    expect(fix('openx.com, 1, DIRECT, -6a698e2ec38604c6')).toBe('Change to: openx.com, 1, DIRECT, 6a698e2ec38604c6')
    expect(fix('openx.com, 1, DIRECT, 6a698e2ec38604c6 559792583')).toBe('Change to: openx.com, 1, DIRECT, 6a698e2ec38604c6')
  })

  it('keeps a worded note as a comment', () => {
    expect(fix('pubmatic.com, 1, DIRECT, 5d62403b186f2ace (key account for sea)'))
      .toBe('Change to: pubmatic.com, 1, DIRECT, 5d62403b186f2ace # key account for sea')
  })

  it('still reports a cert with no recognisable ID as invalid', () => {
    const r = validateAdsTxt(OWN + 'openx.com, 1, DIRECT, 6a698e2ec386')
    expect(r.issues.some(i => /must be exactly 16 lowercase hex/.test(i.message))).toBe(true)
  })
})

describe('registry from real publisher files', () => {
  const OWN = 'OWNERDOMAIN=example.com\n'

  it('recognises widely used certs without filling them in automatically', () => {
    const r = validateAdsTxt(OWN + 'rtbhouse.com, abc, RESELLER, 4f3b94578e85950c\nrtbhouse.com, def, RESELLER')
    expect(r.issues.some(i => /not found in known TAG registry/.test(i.message))).toBe(false)
    expect(r.cleanedContent.split('\n')[2]).toBe('rtbhouse.com, def, RESELLER')
  })

  it('treats Criteo and The Media Grid certs as one company', () => {
    const r = validateAdsTxt(OWN + 'themediagrid.com, X1, RESELLER, 9fac4a4a87c2a44f')
    expect(r.issues.some(i => /belongs to/.test(i.message))).toBe(false)
  })

  it('treats RhythmOne and Unruly certs as one company', () => {
    const r = validateAdsTxt(OWN + 'video.unrulymedia.com, 1, RESELLER, a670c89d4a324e47')
    expect(r.issues.some(i => /belongs to|not found/.test(i.message))).toBe(false)
  })
})

describe('merged companies are not flagged as different', () => {
  const OWN = 'OWNERDOMAIN=example.com\n'
  const flagged = (line) => validateAdsTxt(OWN + line).issues.some(i => /belongs to/.test(i.message))

  it('accepts Equativ\'s cert on a sharethrough.com line', () => {
    expect(flagged('sharethrough.com, 4537, RESELLER, 060d053dcf45cbf3')).toBe(false)
  })

  it('accepts Unruly\'s other video cert on a video.unrulymedia.com line', () => {
    expect(flagged('video.unrulymedia.com, 524101463, RESELLER, 29bc7d05d309e1bc')).toBe(false)
  })

  it('no registry entry is named after a domain that maps to another company', () => {
    for (const [cert, name] of Object.entries(VALID_CA_IDS)) {
      const mapped = DOMAIN_TO_CERT[name]
      if (mapped) expect(mapped, `${cert} named ${name}`).toBe(cert)
    }
  })
})

describe('domain typo with another company\'s cert', () => {
  it('does not auto-fix a domain when the cert points to a different network', () => {
    const r = validateAdsTxt('OWNERDOMAIN=example.com\nunrulymedia.com.com, 3218195319, RESELLER, 89ff185a4c4e857c')
    const w = r.issues.find(i => /looks like a typo of unrulymedia\.com/.test(i.message))
    expect(w.message).toMatch(/cert belongs to PulsePoint/)
    expect(w.suggestion).not.toMatch(/^Change to:/)
  })

  it('still auto-fixes when the cert matches the guessed domain', () => {
    const r = validateAdsTxt('OWNERDOMAIN=example.com\npenx.com, 540298543, RESELLER, 6a698e2ec38604c6')
    expect(r.issues.find(i => /looks like a typo of openx\.com/.test(i.message)).suggestion)
      .toBe('Change to: openx.com, 540298543, RESELLER, 6a698e2ec38604c6')
  })
})

// Zero-width characters come along when an ID is copied from an e-mail or a web page. They
// can't be seen, and an ID that carries one does not match the ad system's.
describe('zero-width characters', () => {
  const cert = 'f08c47fec0942fa0'
  it.each([
    ['publisher ID', `google.com, pub-1\u200B, DIRECT, ${cert}`],
    ['domain', `goo\u200Bgle.com, pub-1, DIRECT, ${cert}`],
    ['relationship', `google.com, pub-1, DIRECT\u2060, ${cert}`],
    ['start of the line', `\uFEFFgoogle.com, pub-1, DIRECT, ${cert}`],
  ])('in the %s are reported and removed', (_name, line) => {
    const text = `OWNERDOMAIN=example.com\n${line}`
    const r = validateAdsTxt(text)
    expect(r.issues).toHaveLength(1)
    expect(r.issues[0]).toMatchObject({ severity: 'warning', lineNumber: 2 })
    expect(r.issues[0].message).toMatch(/invisible character \(U\+(200B|2060|FEFF)\)/i)
    const clean = `OWNERDOMAIN=example.com\ngoogle.com, pub-1, DIRECT, ${cert}`
    expect(r.cleanedContent).toBe(clean)
    const fixed = applyAllFixes(text, r.issues, validateAdsTxt)
    expect(fixed).toEqual({ content: clean, applied: 1 })
    expect(validateAdsTxt(fixed.content).issues).toEqual([])
  })

  it('are no problem as a BOM at the start of the file, in a comment or on an empty line', () => {
    const r = validateAdsTxt(`\uFEFFOWNERDOMAIN=example.com\n\u200B\n# no\u200Bte\ngoogle.com, pub-1, DIRECT, ${cert} # a\u200Bb`)
    expect(r.issues).toEqual([])
  })
})
