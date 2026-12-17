// sellers.json (IAB Tech Lab) cross-check for app-ads.txt records. Pure logic only:
// fetching the files is done elsewhere, so this stays testable without a network.
//
// sellers.json lists every account an ad system pays out to:
//   { "sellers": [{ "seller_id": "123", "seller_type": "PUBLISHER" | "INTERMEDIARY" | "BOTH",
//                   "domain": "example.com", "name": "…", "is_confidential": 0 | 1 }] }

const SELLER_TYPES = new Set(['PUBLISHER', 'INTERMEDIARY', 'BOTH'])

const normalizeId = (id) => String(id ?? '').trim().toLowerCase()
const normalizeDomain = (d) => String(d ?? '').trim().toLowerCase().replace(/^www\./, '')

/**
 * Parses sellers.json text into a Map keyed by normalized seller_id.
 * Throws an Error with a readable message when the file is not usable.
 */
export function parseSellersJson(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('sellers.json is not valid JSON')
  }
  if (!data || !Array.isArray(data.sellers)) {
    throw new Error('sellers.json has no "sellers" array')
  }
  const map = new Map()
  for (const s of data.sellers) {
    if (!s || s.seller_id === undefined || s.seller_id === null) continue
    const id = normalizeId(s.seller_id)
    // First entry wins: a duplicated seller_id is the ad system's own data problem,
    // and the first one is what most buyers' crawlers would read too.
    if (!map.has(id)) map.set(id, s)
  }
  return map
}

/**
 * Checks one app-ads.txt record against its ad system's sellers.json.
 *
 * - `not-found`: the publisher ID is not listed, so buyers cannot verify the path.
 * - `type-mismatch`: DIRECT should be a PUBLISHER (or BOTH) account, RESELLER an
 *   INTERMEDIARY (or BOTH) one.
 * - `domain-mismatch`: a DIRECT, non-confidential PUBLISHER seller whose domain differs
 *   from the file's OWNERDOMAIN.
 * - `ok`: none of the above.
 */
export function checkRecordAgainstSellers(record, sellers, ownerDomain = null) {
  const seller = sellers.get(normalizeId(record.publisherId))
  if (!seller) return { status: 'not-found', seller: null }

  const rel = String(record.relationship).toUpperCase()
  const type = String(seller.seller_type ?? '').toUpperCase()
  if (SELLER_TYPES.has(type)) {
    const expected = rel === 'DIRECT' ? 'PUBLISHER' : rel === 'RESELLER' ? 'INTERMEDIARY' : null
    if (expected && type !== expected && type !== 'BOTH') {
      return { status: 'type-mismatch', seller, expected }
    }
  }

  const confidential = seller.is_confidential === 1 || seller.is_confidential === true
  if (
    rel === 'DIRECT' && type === 'PUBLISHER' && !confidential &&
    ownerDomain && seller.domain &&
    normalizeDomain(seller.domain) !== normalizeDomain(ownerDomain)
  ) {
    return { status: 'domain-mismatch', seller }
  }
  return { status: 'ok', seller }
}

/**
 * Checks every record of one ad system against its parsed sellers.json and groups the
 * publisher IDs by result.
 */
export function summarizeDomainSellers(records, sellers, ownerDomain = null) {
  const summary = { ok: [], notFound: [], typeMismatch: [], domainMismatch: [] }
  const key = { ok: 'ok', 'not-found': 'notFound', 'type-mismatch': 'typeMismatch', 'domain-mismatch': 'domainMismatch' }
  for (const r of records) {
    summary[key[checkRecordAgainstSellers(r, sellers, ownerDomain).status]].push(r.publisherId)
  }
  return summary
}

/** sellers.json lives at the root of the ad system's domain. */
export function sellersJsonUrl(domain) {
  return `https://${String(domain).trim().toLowerCase()}/sellers.json`
}
