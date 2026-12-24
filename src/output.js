import { stripInvisibleSpaces } from './validator.js'

const VARIABLE_LINE = /^[A-Za-z]+\s*=/

// The validator splits on CRLF, CR and LF, but every editor action (Apply fix, Remove
// line, Jump to line, sorting) splits on LF. A file with old Mac CR-only endings was
// validated line by line while none of its fixes could land, so loaded text is
// normalized to LF once, on the way into the editor. (A textarea does the same to typed
// or pasted text by itself.)
export function normalizeLineEndings(text) {
  return text.replace(/\r\n?/g, '\n')
}

// Sorts cleaned output A–Z while keeping file structure intact: comments/blank lines
// first, then variable declarations (OWNERDOMAIN=… etc.) in original order, then records.
export function sortCleanedOutput(content, statuses = []) {
  const headers = [], variables = [], dataRows = []
  content.split('\n').forEach((line, i) => {
    const t = line.trim()
    const row = { line, status: statuses[i] ?? null }
    if (!t || t.startsWith('#')) headers.push(row)
    else if (VARIABLE_LINE.test(t)) variables.push(row)
    else dataRows.push(row)
  })
  // Compare trimmed text, not the raw line: a malformed record kept verbatim (e.g. too
  // few fields, pushed as-is so the user can see and fix it) can carry original leading
  // whitespace, which would otherwise sort before every real domain and jump to the top
  // of the list regardless of its actual content.
  dataRows.sort((a, b) => a.line.trim().localeCompare(b.line.trim()))
  const all = [...headers, ...variables, ...dataRows]
  return { content: all.map(r => r.line).join('\n'), statuses: all.map(r => r.status) }
}

// Sorts parsed records the same way "Sort A-Z" orders the cleaned-output
// panel/.txt download, so the JSON export matches it. sortCleanedOutput
// above sorts by full LINE TEXT, which already breaks ties between two
// records sharing a domain by whatever comes after it (publisher ID,
// then relationship, then cert) — domain-only comparison left those ties
// to fall back to each record's position in the ORIGINAL file, which
// could (and for any publisher with multiple records per domain, would)
// disagree with the full-line order shown on screen.
// Field order here must match recordParts in validator.js's validateAdsTxt
// (domain, publisherId, relationship, certId), PLUS extensionData (the
// `;`-delimited trailing part of the line, carried on each record as
// `extensions`) — that's the order cleanedLine joins/appends them in,
// which is what sortCleanedOutput's full-line sort actually compares.
// validator.js's dedup key (recordKey) does NOT include extensionData, so
// two records can legitimately share domain+publisherId+relationship+cert
// and still both survive with different extensions — exactly the tie this
// field exists to break. If a field is ever added there, add it here too,
// in the same position, or this falls back out of sync with it again.
//
// Inline comments (e.g. "# note") are appended after extensionData in
// cleanedLine but are never stored on the record object, so two records
// tied on every field above but differing only by inline comment can still
// disagree with sortCleanedOutput's order — an accepted, currently
// unreachable-in-practice gap (comments aren't exported to JSON at all).
export function sortRecordsForExport(records) {
  return records.toSorted((a, b) =>
    a.domain.localeCompare(b.domain) ||
    a.publisherId.localeCompare(b.publisherId) ||
    a.relationship.localeCompare(b.relationship) ||
    (a.certId || '').localeCompare(b.certId || '') ||
    (a.extensions || '').localeCompare(b.extensions || '')
  )
}

// True when line `n` (1-based) still reads what `issue` was raised against. The issue
// list can lag behind the editor by one debounce, so every fix and removal checks this
// first instead of overwriting whatever line now sits at that index.
export function lineMatchesIssue(lines, issue) {
  const n = issue?.lineNumber
  return n > 0 && n <= lines.length && stripInvisibleSpaces(lines[n - 1]).trim() === issue.original
}

// The replacement line an issue offers as an auto-fix, or null. validator.js emits
// auto-applicable suggestions only in the "Change to: <line>" form. It is several lines
// when the original held several records.
export function fixLineFor(issue) {
  return issue?.suggestion?.match(/Change to: ([\s\S]+)$/)?.[1] ?? null
}

// Applies every "Change to:" fix in one pass. Same guard as the single Apply fix
// button: a fix lands only if its line still reads exactly what the issue was raised
// against (the issue list can lag behind the editor by one debounce). If two issues
// point at the same line, the first one wins, so one edit never overwrites another.
// A line can need two fixes (a mistyped domain and stray characters around the cert),
// so with `revalidate` the pass repeats on the fresh issues until nothing more applies.
export function applyAllFixes(content, issues, revalidate = null, maxRounds = 5) {
  let applied = 0
  for (let round = 0; round < maxRounds; round++) {
    const pass = applyFixesOnce(content, issues)
    content = pass.content
    applied += pass.applied
    if (!revalidate || pass.applied === 0) break
    issues = revalidate(content).issues
  }
  return { content, applied }
}

function applyFixesOnce(content, issues) {
  const lines = content.split('\n')
  const touched = new Set()
  let applied = 0
  for (const issue of issues) {
    const fix = fixLineFor(issue)
    const n = issue.lineNumber
    if (!fix || touched.has(n) || !lineMatchesIssue(lines, issue)) continue
    lines[n - 1] = fix
    touched.add(n)
    applied++
  }
  return { content: lines.join('\n'), applied }
}

// Removes the line an issue was raised against, with the same staleness guard as
// applyAllFixes. Returns the new content, or null when the line no longer matches.
export function removeIssueLine(content, issue) {
  const lines = content.split('\n')
  if (!lineMatchesIssue(lines, issue)) return null
  lines.splice(issue.lineNumber - 1, 1)
  return lines.join('\n')
}

// Groups records by ad-system domain: DIRECT/RESELLER counts, whether any line for that
// domain carries a certification authority ID, and the network's display name when it
// is one of the known top networks. Sorted by record count, then domain.
export function summarizeByNetwork(records, knownNetworks = []) {
  const names = new Map(knownNetworks.map(n => [n.domain, n.name]))
  const byDomain = new Map()
  for (const r of records) {
    const key = r.domain.toLowerCase()
    let row = byDomain.get(key)
    if (!row) {
      row = { domain: key, networkName: names.get(key) ?? null, direct: 0, reseller: 0, total: 0, hasCert: false }
      byDomain.set(key, row)
    }
    const rel = String(r.relationship).toUpperCase()
    if (rel === 'DIRECT') row.direct++
    else if (rel === 'RESELLER') row.reseller++
    row.total++
    if (r.certId) row.hasCert = true
  }
  return [...byDomain.values()].sort((a, b) => b.total - a.total || a.domain.localeCompare(b.domain))
}

// True when a file of meaningful size is mostly indirect (RESELLER) paths, which buyers
// tend to discount and which is worth an audit.
export const HIGH_RESELLER_MIN_RECORDS = 20
export const HIGH_RESELLER_RATIO = 0.85
export function hasHighResellerRatio(records) {
  if (records.length < HIGH_RESELLER_MIN_RECORDS) return false
  const resellers = records.filter(r => String(r.relationship).toUpperCase() === 'RESELLER').length
  return resellers / records.length > HIGH_RESELLER_RATIO
}
