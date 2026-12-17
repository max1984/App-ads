import { describe, it, expect } from 'vitest'
import { parseSellersJson, checkRecordAgainstSellers, summarizeDomainSellers, sellersJsonUrl } from '../sellers.js'

const SELLERS = JSON.stringify({
  sellers: [
    { seller_id: 'pub-111', seller_type: 'PUBLISHER', domain: 'www.Example.com' },
    { seller_id: 'pub-222', seller_type: 'INTERMEDIARY', domain: 'reseller.com' },
    { seller_id: 'pub-333', seller_type: 'BOTH', domain: 'other.com' },
    { seller_id: 'pub-444', seller_type: 'PUBLISHER', is_confidential: 1 },
    { seller_id: 'pub-111', seller_type: 'INTERMEDIARY' },
  ],
})

const rec = (publisherId, relationship) => ({ domain: 'adsystem.com', publisherId, relationship })

describe('parseSellersJson', () => {
  it('indexes sellers by normalized seller_id, first entry wins', () => {
    const map = parseSellersJson(SELLERS)
    expect(map.size).toBe(4)
    expect(map.get('pub-111').seller_type).toBe('PUBLISHER')
  })

  it('rejects invalid JSON and files without a sellers array', () => {
    expect(() => parseSellersJson('<html>')).toThrow(/not valid JSON/)
    expect(() => parseSellersJson('{"foo": []}')).toThrow(/no "sellers" array/)
  })
})

describe('checkRecordAgainstSellers', () => {
  const sellers = parseSellersJson(SELLERS)

  it('accepts a DIRECT publisher whose domain matches OWNERDOMAIN (case and www ignored)', () => {
    expect(checkRecordAgainstSellers(rec(' PUB-111 ', 'direct'), sellers, 'example.com').status).toBe('ok')
  })

  it('flags an unknown publisher ID', () => {
    expect(checkRecordAgainstSellers(rec('pub-999', 'DIRECT'), sellers).status).toBe('not-found')
  })

  it('flags a relationship that contradicts seller_type, but BOTH fits either', () => {
    expect(checkRecordAgainstSellers(rec('pub-222', 'DIRECT'), sellers)).toMatchObject({
      status: 'type-mismatch', expected: 'PUBLISHER',
    })
    expect(checkRecordAgainstSellers(rec('pub-111', 'RESELLER'), sellers).status).toBe('type-mismatch')
    expect(checkRecordAgainstSellers(rec('pub-333', 'DIRECT'), sellers).status).toBe('ok')
    expect(checkRecordAgainstSellers(rec('pub-333', 'RESELLER'), sellers).status).toBe('ok')
  })

  it('flags a DIRECT publisher whose domain differs from OWNERDOMAIN', () => {
    expect(checkRecordAgainstSellers(rec('pub-111', 'DIRECT'), sellers, 'someone-else.com').status)
      .toBe('domain-mismatch')
  })

  it('skips the domain check for confidential sellers and when OWNERDOMAIN is missing', () => {
    expect(checkRecordAgainstSellers(rec('pub-444', 'DIRECT'), sellers, 'example.com').status).toBe('ok')
    expect(checkRecordAgainstSellers(rec('pub-111', 'DIRECT'), sellers, null).status).toBe('ok')
  })
})

describe('summarizeDomainSellers', () => {
  it('groups publisher IDs by result', () => {
    const sellers = parseSellersJson(SELLERS)
    const summary = summarizeDomainSellers(
      [rec('pub-111', 'DIRECT'), rec('pub-999', 'DIRECT'), rec('pub-222', 'DIRECT'), rec('pub-333', 'RESELLER')],
      sellers,
      'example.com'
    )
    expect(summary).toEqual({ ok: ['pub-111', 'pub-333'], notFound: ['pub-999'], typeMismatch: ['pub-222'], domainMismatch: [] })
  })

  it('builds the sellers.json URL at the domain root', () => {
    expect(sellersJsonUrl(' Google.com ')).toBe('https://google.com/sellers.json')
  })
})
