const DOMAIN_REGEX = /^(?=.{1,253}$)(?!-)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/
const TAG_CERT_REGEX = /^[0-9a-f]{16}$/  // TAG cert IDs are exactly 16 lowercase hex chars

const SUPPORTED_VARIABLES = new Set([
  'CONTACT', 'SUBDOMAIN', 'INVENTORYPARTNERDOMAIN', 'OWNERDOMAIN', 'MANAGERDOMAIN'
])

// These variables must hold a bare domain per the IAB spec (CONTACT may be an email/URL, so it's excluded).
const DOMAIN_VARIABLES = new Set(['SUBDOMAIN', 'INVENTORYPARTNERDOMAIN', 'OWNERDOMAIN', 'MANAGERDOMAIN'])

// Per IAB spec, CONTACT/SUBDOMAIN/INVENTORYPARTNERDOMAIN may legitimately appear on
// multiple lines (confirmed via spec lookup for SUBDOMAIN/INVENTORYPARTNERDOMAIN; CONTACT
// explicitly supports several contact methods) — unlike OWNERDOMAIN (single value) and
// MANAGERDOMAIN (one per country, already tracked separately via managerDomainsByCountry).
// `variables[varName]` below only ever keeps whichever line was parsed LAST, so these three
// need their own list to avoid silently losing every other line's value.
const MULTI_VALUE_VARIABLES = new Set(['CONTACT', 'SUBDOMAIN', 'INVENTORYPARTNERDOMAIN'])

/** Email, http(s) URL, bare domain with optional path, or a phone number with at least 7 digits. */
export function looksLikeContact(value) {
  const v = value.trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return true
  if (/^https?:\/\/\S+$/i.test(v)) return true
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v)) return true
  return /^\+?[\d\s().-]+$/.test(v) && (v.match(/\d/g) || []).length >= 7
}

export const TOP_NETWORKS = [
  { domain: 'google.com',         name: 'Google (Authorized Buyers)' },
  { domain: 'appnexus.com',       name: 'AppNexus / Xandr' },
  { domain: 'rubiconproject.com', name: 'Magnite / Rubicon Project' },
  { domain: 'pubmatic.com',       name: 'PubMatic' },
  { domain: 'openx.com',         name: 'OpenX' },
  { domain: 'indexexchange.com',  name: 'Index Exchange' },
  { domain: 'criteo.com',         name: 'Criteo' },
  { domain: 'triplelift.com',     name: 'TripleLift' },
  { domain: 'aps.amazon.com',     name: 'Amazon Publisher Services' },
  { domain: 'facebook.com',       name: 'Meta Audience Network' },
  { domain: 'inmobi.com',         name: 'InMobi' },
  { domain: 'applovin.com',       name: 'AppLovin' },
  { domain: 'ironsrc.com',        name: 'ironSource' },
  { domain: 'vungle.com',         name: 'Vungle (Liftoff)' },
  { domain: 'adcolony.com',       name: 'AdColony' },
  { domain: 'chartboost.com',     name: 'Chartboost' },
  { domain: 'smaato.com',         name: 'Smaato' },
  { domain: 'mintegral.com',      name: 'Mintegral' },
  { domain: 'sovrn.com',          name: 'Sovrn / Lijit' },
  { domain: 'sharethrough.com',   name: 'Sharethrough' },
]

// TAG Certified Against Fraud IDs — cert ID → network name
export const VALID_CA_IDS = {
  // Google
  'f08c47fec0942fa0': 'Google (Authorized Buyers / DFP)',
  // SpotX — seen only with spotx.tv / spotxchange.com in 16 large publishers' app-ads.txt files (checked 2026-12-18);
  // was labelled as a Google cert, which hid a SpotX cert pasted onto a google.com line.
  '7842df1d2fe2db34': 'SpotX',
  // Meta / Facebook
  'c3e20eee3f780d68': 'Meta (Facebook Audience Network)',
  // Amazon
  '18e5c4a0b8280590': 'Amazon Publisher Services (unverified)',
  // Magnite (formerly Rubicon Project)
  '0bfd66d529a55807': 'Magnite (Rubicon Project)',
  // PubMatic
  '5d62403b186f2ace': 'PubMatic',
  // OpenX
  '6a698e2ec38604c6': 'OpenX',
  // AppNexus / Xandr
  'f5ab79cb980f11d1': 'AppNexus / Xandr',
  // Index Exchange
  '50b1c356f2c5c8fc': 'Index Exchange',
  // Criteo
  '9fac4a4a87c2a44f': 'Criteo',
  // District M — seen only with districtm.io in 16 large publishers' app-ads.txt files (checked 2026-12-18) (was labelled Criteo).
  '3fd707be9c4527c3': 'District M',
  // Sharethrough
  // Sharethrough merged with Equativ; 14 of 16 large publishers' files put Equativ's cert on
  // sharethrough.com lines too, so both certs count as one company.
  'd53b998a7bd4ecd2': 'Equativ (Sharethrough)',
  // Sovrn / Lijit
  'fafdf38b16bf6b2b': 'Sovrn / Lijit',
  // TripleLift
  '6c33edb13117fd86': 'TripleLift',
  // Yieldmo — seen only with yieldmo.com in 16 large publishers' app-ads.txt files (checked 2026-12-18) (was labelled TripleLift).
  '6a92c77cfc3d2258': 'Yieldmo',
  // Smaato
  '07bcf65f187117b4': 'Smaato',
  // LoopMe
  '6c8d5f95897a5a3b': 'LoopMe',
  // InMobi
  '83e75a7ae333ca9d': 'InMobi',
  '9e1ce09b7cb0e6e8': 'InMobi',
  // The Media Grid
  // Criteo and The Media Grid (owned by Criteo) use both of each other's certs in real files.
  '35d5010d7789b49d': 'Criteo (The Media Grid)',
  // PulsePoint / ContextWeb
  '89ff185a4c4e857c': 'PulsePoint (ContextWeb)',
  // Conversant
  '03113cd04947736d': 'Conversant Media',
  // E-Planning
  'c1ba615865ed87b2': 'E-Planning',
  // PubNative
  'd641df8625486a7b': 'PubNative (Verve Group)',
  // Sonobi
  'd1a215d9eb5aee9e': 'Sonobi',
  // Smart AdServer (Equativ)
  '060d053dcf45cbf3': 'Equativ (Smart AdServer)',
  // Adform
  '9f5210a2f0999e32': 'Adform',
  // Yahoo / Verizon Media
  'e1a5b5b6e3255540': 'Yahoo (Verizon Media)',
  // Same company as the ID above across its rebrand history — must stay named "Yahoo (...)"
  // (not e.g. "Verizon Media / Oath") so companyOf() resolves both to the same first word and
  // this alternate cert doesn't trip the "belongs to a different company" mismatch warning.
  'e1a5b5b704a45b4e': 'Yahoo (Verizon Media / Oath)',
  // Unruly Media
  '6f752381ad5ec0e5': 'Unruly Media',
  // Unruly and RhythmOne merged; in real files these certs sit on rhythmone.com (16 files),
  // video.unrulymedia.com (13–16) and unrulymedia.com (8). "Unruly" prefix keeps them one company.
  'a670c89d4a324e47': 'Unruly (RhythmOne)',
  '98c21ef9a666c68b': 'Unruly Media (alternate)',
  // AdColony (Digital Turbine)
  '1ad675c9de6b5176': 'Digital Turbine (AdColony, Fyber)',
  // MobFox
  '5529a3d1f59865be': 'MobFox',
  // Chartboost
  'c09acac31a81d462': 'Chartboost (unverified)',
  // AppLovin
  '7118c6312e0b7d84': 'AppLovin (unverified)',
  // IronSource
  'a670e2c36b2c2a9d': 'IronSource (unverified)',
  // ironSource — on ironsrc.com lines in 15 of 16 large publishers' files (checked 2026-12-18);
  // risecodes.com uses the same cert.
  '79929e88b2ba73bc': 'ironSource (ironsrc.com)',
  // Unity Ads — the DIRECT line in Unity's own docs (com.unity.ads 3.4 manual, "app-ads.txt
  // support"): `unity3d.com, [Developer ID], DIRECT, 96cabb5fbdde37a7`.
  '96cabb5fbdde37a7': 'Unity Ads',
  // Taboola — seen only with taboola.com in 16 large publishers' app-ads.txt files (checked 2026-12-18) (was labelled Unity Ads).
  'c228e6794e811952': 'Taboola',
  // Fyber / Digital Turbine
  '59c49ff303f41b7f': 'Fyber (unverified)',
  // MoPub (deprecated)
  'a2765ed5dbc692ec': 'MoPub (Twitter, deprecated)',
  // Vungle / Liftoff
  '4c559b06b9b9483b': 'Vungle (unverified)',
  // Seen on every vungle.com line in large publishers' files (see DOMAIN_TO_CERT).
  'c107d686becd2d77': 'Vungle (Liftoff)',
  // 33Across
  'bbea06d9c4d2853c': '33Across',
  // Undertone
  'd954590d0cb265b9': 'Undertone',
  // EMX Digital
  '1e1d41537f7cad7f': 'EMX Digital',
  // Beachfront
  'e2541279e8e2ca4d': 'Beachfront',
  // Consumable
  'aefcd3d2f45b5070': 'Consumable',
  // Opera
  '55a0c5fd61378de3': 'Opera',
  // Vidazoo
  'b6ada874b4d7d0b2': 'Vidazoo',
  // Video Heroes
  '064bc410192443d8': 'Video Heroes',
  // The Brave
  'c25b2154543746ac': 'The Brave',
  // MGID
  'd4c29acad76ce94f': 'MGID',
  // Luna Media
  '524ecb396915caaf': 'Luna Media',
  // Algorix
  '5b394c12fea27a1d': 'Algorix',
  // AdView
  '1b2cc038a11ea319': 'AdView',
  // Mintegral
  '0aeed750c80d6423': 'Mintegral',
  // Triton Digital
  '19b4454d0b87b58b': 'Triton Digital',
  // IMDS
  'ae6c32151e71f19d': 'IMDS',
  // ConnectAd
  '85ac85a30c93b3e5': 'ConnectAd',
  // PubWise
  'c327c91a93a7cdd3': 'PubWise',
  // Axonix
  'bc385f2b4a87b721': 'Axonix',
  // IION
  '013a29748465dc57': 'IION',
  // TopOnAd
  '1d49fe424a1a456d': 'TopOnAd',
  // TVP
  '1125b6434104a723': 'TVP',
  // ACEex
  'b1cf3c874d5c6682': 'ACEex',
  // POKKT
  'c45702d9311e25fd': 'POKKT',
  // Hindsight Solutions
  '20e30b2ae1f670f2': 'Hindsight Solutions',
  // BizzClick
  '7e936b1feafdaa61': 'BizzClick',
  // Blis
  '61453ae19a4b73f4': 'Blis',
  // Bold Win
  '71746737d0bab951': 'Bold Win',
  // Adyoulike
  '4ad745ead2958bf7': 'Adyoulike',
  // Keenkale
  '6c1c00b269ccdfa4': 'Keenkale',
  // xAd / GroundTruth
  '81cbf0a75a5e0e9a': 'xAd / GroundTruth',
  // Added 2026-12-18 from real data: every one of these appeared with this single cert in
  // 15–16 of the 16 large game publishers' app-ads.txt files checked (none with another cert).
  '1a4e959a1b50034a': 'Tremor Video',
  'feb28ed826dcf532': 'TargetSpot',
  '59c49fa9598a0117': 'LKQD',
  'd9c86e5dec870222': 'GothamAds',
  '2af98acdee0e81ed': 'Connatix',
  'e108f11b2cdf7d5b': 'Synacor',
  'e365c871a27c655d': 'SelectMedia',
  '6c4d5f85197a5b3c': 'MaxMobi',
  '4f12311e6ed900a3': 'Kubient',
  // Seen with one ad system's domain in ≥5 of 16 large game publishers' app-ads.txt files
  // (checked 2026-12-18); named after that domain. Registry only: these are recognised as
  // real certs but never filled in automatically.
  '45ff185b4c4e857d': '9dotsmedia.com',
  '7f4ea9029ac04e53': 'ad-generation.jp',
  '9db78999b9b1de0b': 'adelion.com',
  'dd263a8a859bd0e0': 'adsbynimbus.com',
  '7de89dc7742b5b11': 'adtelligent.com',
  '8ce87912eb022a51': 'adtelligent.com',
  'bf66753b8f380142': 'adtiming.com',
  'c9688a22012618e7': 'adwmg.com',
  '78b21b97965ec3f8': 'aniview.com',
  '1c1b7acf4992136c': 'anzu.io',
  '8a0d6dfd5ad71d9f': 'apexflowsdk.com',
  'ed8c126ea5971415': 'app-stock.com',
  'a1ec18f907fa9191': 'appush.com',
  '92bf3d4bb7d08ded': 'bidfuse.com',
  '6ecc87a1e0269657': 'bidscube.com',
  '12fb5e50ae313a16': 'bidstack.com',
  '857f31ba6ad60131': 'bridgeupp.com',
  '08a6b436f8183ac9': 'carambo.la',
  '49a66ce31a704197': 'chocolateplatform.com',
  '1b929e6459dfc260': 'cpmstar.com',
  '4daba13e2b0dfd92': 'dauup.com',
  'b8ef6894818f9863': 'eliteappgrade.com',
  'cb58d2185b16309a': 'engagemedia.tv',
  '2cec374be7db7217': 'eyeconicspot.com',
  'f3e384c386126e9d': 'frameplay.gg',
  '74e8e47458f74754': 'freewheel.tv',
  '6e0ed2d8104a4234': 'gadsme.com',
  '9df283b2158909d5': 'gameloft.com',
  'b3bb5a9415a362a1': 'gravite.net',
  '9d8dfe5c6b00fb37': 'growintech.co',
  'ffdef49475d318a9': 'gumgum.com',
  '8728b7e97e589da4': 'incrementx.com',
  '98ccdd9948ed08da': 'kargo.com',
  'a109366414b7335e': 'kidoz.net',
  'b1d30350acaf0176': 'leanback.digital',
  '7829010c5bebd1fb': 'lemmatechnologies.com',
  'd5bc086179635df0': 'limpid.tv',
  '1ddf21e4cc2e32a1': 'markappmedia.site',
  '8624339f102fb076': 'mars.media',
  '818f58666cabc936': 'media.net',
  '71e88b065d69c021': 'mobilefuse.com',
  '74b46c0ea83967ca': 'mopub.com',
  '8c33fe1bd714ffd7': 'my-cast.tv',
  '59521ca7cc5e9fee': 'nativo.com',
  'ca3509163a633862': 'netmarvel.com',
  '65bd090fa4a1e3d6': 'nextmillennium.io',
  '3aff2148687b274b': 'ninthdecimal.com',
  '36cfd73091d5c3fc': 'odeeo.io',
  'cd730d2f56b472c4': 'orangeclickmedia.com',
  '0f386b90a31b81ee': 'outbrain.com',
  '92011346d63d3c30': 'playdigo.com',
  'b42d42eb28400efa': 'programmaticx.ai',
  '49d090fecd21b8ae': 'refine.direct',
  'a214660d545dc971': 'robust-apps.com',
  '4f3b94578e85950c': 'rtbhouse.com',
  'a9bd8fda17435929': 'shinka.io',
  '98eb473904e71631': 'smartbid.ai',
  'fd2bde0ff2e62c5d': 'smartyads.com',
  '9f2711e9aaa9f992': 'spinx.biz',
  '077e5f709d15bdbb': 'spotim.market',
  'a24eb641fc82e93d': 'springserve.com',
  '706a53c9da3b4cee': 'superawesome.tv',
  '6c5b49d96ec1b458': 'supply.colossusssp.com',
  '29e595b1aeb5904d': 'tapjoy.com',
  '9f375a07da0318ec': 'tappx.com',
  'a64ec5f1692003c1': 'tradplusad.com',
  '29bc7d05d309e1bc': 'Unruly Media (video.unrulymedia.com)',
  '819580c2afa8a3aa': 'videoshakers.tv',
  '8db795910158017c': 'vistarsagency.com',
  '9009ef0379162448': 'voisetech.com',
  'c6daee9168853e2d': 'vrtcal.com',
  '03facf30f100112b': 'widesound.io',
  // Seen with one ad system's domain in 3–4 of 16 large publishers' files (checked 2026-12-19);
  // recognised only, never filled in automatically.
  '2b1a2f9cd997fcab': 'adverty.com',
  '4b0cec5c9072d7d7': 'audiomob.com',
  'a05085f3142a1ca8': 'epom.com',
  'a960877e77e58dd6': 'firstimpression.io',
  '31ac53fec2772a83': 'gammassp.com',
  '99ca9a2050fa3047': 'jwplayer.com',
  '7a07b764e0bdb717': 'lightad.com',
  'aec3f6f87bcd4418': 'novicue.com',
  '89744fa00d7520a6': 'ogury.com',
  'e13573517ff1415e': 'rierra-ads.com',
  'a670c6e1d7e3d3c1': 'rtbhouse.com',
  'a272bc30660e7ec7': 'screencore.io',
  '7eced0fa02afc202': 'soundstack.com',
}

// Domain → cert ID mapping (derived from known TAG certifications)
// Ad networks that no longer exist; a line for them can only be leftover clutter.
// MoPub: shut down on 31 March 2022 after AppLovin bought it (blog.applovin.com).
export const SHUT_DOWN_NETWORKS = {
  'mopub.com': 'MoPub was shut down on 31 March 2022 (acquired by AppLovin).',
}

export const DOMAIN_TO_CERT = {
  // Google
  'google.com':              'f08c47fec0942fa0',
  'googleadservices.com':    'f08c47fec0942fa0',
  // Meta
  'facebook.com':            'c3e20eee3f780d68',
  // Amazon: no auto-filled cert — checked 2026-12-18 against the app-ads.txt files of 16 large game publishers (king.com, zynga.com, rovio.com, voodoo.io, scopely.com, …): 106 aps.amazon.com lines carry no
  // cert at all and 18e5c4a0b8280590 never appears, so it was not safe to add on the user's behalf.
  // Magnite / Rubicon Project
  'rubiconproject.com':      '0bfd66d529a55807',
  'magnite.com':             '0bfd66d529a55807',
  // PubMatic
  'pubmatic.com':            '5d62403b186f2ace',
  // OpenX
  'openx.com':               '6a698e2ec38604c6',
  // Unity Ads (source: com.unity.ads 3.4 manual, app-ads.txt support)
  'unity3d.com':             '96cabb5fbdde37a7',
  // AppNexus / Xandr
  'appnexus.com':            'f5ab79cb980f11d1',
  'xandr.com':               'f5ab79cb980f11d1',
  // Index Exchange
  'indexexchange.com':       '50b1c356f2c5c8fc',
  // Criteo
  'criteo.com':              '9fac4a4a87c2a44f',
  // Sharethrough
  'sharethrough.com':        'd53b998a7bd4ecd2',
  // Sovrn / Lijit
  'sovrn.com':               'fafdf38b16bf6b2b',
  'lijit.com':               'fafdf38b16bf6b2b',
  // TripleLift
  'triplelift.com':          '6c33edb13117fd86',
  // Smaato
  'smaato.com':              '07bcf65f187117b4',
  // LoopMe
  'loopme.com':              '6c8d5f95897a5a3b',
  // InMobi
  'inmobi.com':              '83e75a7ae333ca9d',
  // The Media Grid
  'themediagrid.com':        '35d5010d7789b49d',
  // PulsePoint / ContextWeb
  'contextweb.com':          '89ff185a4c4e857c',
  // Conversant
  'conversantmedia.com':     '03113cd04947736d',
  // E-Planning
  'e-planning.net':          'c1ba615865ed87b2',
  // PubNative
  'pubnative.net':           'd641df8625486a7b',
  // Sonobi
  'sonobi.com':              'd1a215d9eb5aee9e',
  // Smart AdServer
  'smartadserver.com':       '060d053dcf45cbf3',
  // Adform
  'adform.com':              '9f5210a2f0999e32',
  // Yahoo
  'yahoo.com':               'e1a5b5b6e3255540',
  // Unruly
  'video.unrulymedia.com':   '6f752381ad5ec0e5',
  'unrulymedia.com':         '6f752381ad5ec0e5',
  // SpotX
  'spotxchange.com':         '7842df1d2fe2db34',
  'spotx.tv':                '7842df1d2fe2db34',
  // MobFox
  'mobfox.com':              '5529a3d1f59865be',
  'uis.mobfox.com':          '5529a3d1f59865be',
  // AdColony
  'adcolony.com':            '1ad675c9de6b5176',
  // Chartboost and AppLovin: no auto-filled cert — in the same check every one of their lines
  // (67 and 1238) had no cert, and the IDs once mapped here never appeared.
  // ironSource: real files list it as ironsrc.com (not ironsource.com, which never appeared).
  'ironsrc.com':             '79929e88b2ba73bc',
  // Liftoff (merged with Vungle) and Telaria (now Tremor) use those companies' certs in the same files.
  'liftoff.ai':              'c107d686becd2d77',
  'telaria.com':             '1a4e959a1b50034a',
  // Vungle / Liftoff — checked 2026-12-18 against the app-ads.txt files of 16 large game publishers (king.com, zynga.com, rovio.com, voodoo.io, scopely.com, …): c107d686becd2d77 on all 26 lines (16 files).
  'vungle.com':              'c107d686becd2d77',
  // Fyber (Digital Turbine) — same check: 1ad675c9de6b5176, Digital Turbine's cert (as AdColony's).
  'fyber.com':               '1ad675c9de6b5176',
  // 33Across
  '33across.com':            'bbea06d9c4d2853c',
  // Yieldmo
  'yieldmo.com':             '6a92c77cfc3d2258',
  // Undertone
  'undertone.com':           'd954590d0cb265b9',
  // EMX Digital
  'emxdgt.com':              '1e1d41537f7cad7f',
  // Beachfront
  'beachfront.com':          'e2541279e8e2ca4d',
  // Consumable
  'consumable.com':          'aefcd3d2f45b5070',
  // Opera
  'opera.com':               '55a0c5fd61378de3',
  // Vidazoo
  'vidazoo.com':             'b6ada874b4d7d0b2',
  // Video Heroes
  'videoheroes.tv':          '064bc410192443d8',
  // The Brave
  'thebrave.io':             'c25b2154543746ac',
  // MGID
  'mgid.com':                'd4c29acad76ce94f',
  // Luna Media
  'lunamedia.io':            '524ecb396915caaf',
  // Algorix
  'algorix.co':              '5b394c12fea27a1d',
  // AdView
  'adview.com':              '1b2cc038a11ea319',
  // Mintegral
  'mintegral.com':           '0aeed750c80d6423',
  // Triton Digital
  'tritondigital.com':       '19b4454d0b87b58b',
  // IMDS
  'imds.tv':                 'ae6c32151e71f19d',
  // ConnectAd
  'connectad.io':            '85ac85a30c93b3e5',
  // PubWise
  'pubwise.io':              'c327c91a93a7cdd3',
  // Axonix
  'axonix.com':              'bc385f2b4a87b721',
  // IION
  'iion.io':                 '013a29748465dc57',
  // TopOnAd
  'toponad.com':             '1d49fe424a1a456d',
  // TVP
  'tvp.tv':                  '1125b6434104a723',
  // ACEex
  'aceex.io':                'b1cf3c874d5c6682',
  // POKKT
  'pokkt.com':               'c45702d9311e25fd',
  // Hindsight Solutions
  'hindsightsolutions.net':  '20e30b2ae1f670f2',
  // BizzClick
  'bizzclick.com':           '7e936b1feafdaa61',
  // Blis
  'blis.com':                '61453ae19a4b73f4',
  // Bold Win
  'bold-win.com':            '71746737d0bab951',
  // Adyoulike
  'adyoulike.com':           '4ad745ead2958bf7',
  // Keenkale
  'keenkale.com':            '6c1c00b269ccdfa4',
  // xAd / GroundTruth
  'xad.com':                 '81cbf0a75a5e0e9a',
  // Added 2026-12-18 from real data: every one of these appeared with this single cert in
  // 15–16 of the 16 large game publishers' app-ads.txt files checked (none with another cert).
  'unity.com':             '96cabb5fbdde37a7',
  'tremorhub.com':         '1a4e959a1b50034a',
  'targetspot.com':        'feb28ed826dcf532',
  'lkqd.net':              '59c49fa9598a0117',
  'gothamads.com':         'd9c86e5dec870222',
  'connatix.com':          '2af98acdee0e81ed',
  'synacor.com':           'e108f11b2cdf7d5b',
  'selectmedia.asia':      'e365c871a27c655d',
  'max-mobi.com':          '6c4d5f85197a5b3c',
  'kubient.com':           '4f12311e6ed900a3',
  'groundtruth.com':       '81cbf0a75a5e0e9a',
  'aol.com':               'e1a5b5b6e3255540',
}

const SEVERITY_RANK = { error: 4, warning: 3, duplicate: 2, filled: 1, corrected: 0 }

function worstOf(a, b) {
  if (!a) return b
  if (!b) return a
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b
}

// 'Google AdSense / AdMob' and 'Google (Authorized Buyers)' are the same company.
// DOMAIN_TO_CERT and VALID_CA_IDS are two hand-maintained tables that must agree: every
// cert ID DOMAIN_TO_CERT maps a domain to must also be a key in VALID_CA_IDS, or the one
// call site below (comparing company names) would call this with undefined and throw,
// taking down validation for every file instead of just showing a degraded message for
// that one line. Tolerating undefined/missing names turns a future table edit that breaks
// this invariant into a harmless wrong-looking warning instead of a hard crash.
/** True when `a` becomes `b` by one inserted, deleted or replaced character. */
function oneEditApart(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  if (a.length === b.length) {
    let diff = 0
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++
    return diff === 1
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  for (let i = 0; i < long.length; i++) {
    if (long.slice(0, i) + long.slice(i + 1) === short) return true
  }
  return false
}

/**
 * A known ad-system domain that `domain` is most likely a typo of: one character off
 * („penx.com” → openx.com, „rubiconproject.co”) or with a doubled TLD
 * („unrulymedia.com.com”). Every such case in 16 large publishers' files (checked
 * 2026-12-18) was a real typo, with no legitimate domain caught.
 */
export function knownDomainTypo(domain) {
  const doubled = domain.match(/^(.+\.([a-z]+))\.\2$/)
  if (doubled && DOMAIN_TO_CERT[doubled[1]]) return doubled[1]
  return Object.keys(DOMAIN_TO_CERT).find(known => oneEditApart(domain, known)) ?? null
}

/** Number of positions at which two equal-length cert IDs differ (Infinity if lengths differ). */
export function hexDistance(a, b) {
  if (a.length !== b.length) return Infinity
  let d = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++
  return d
}

/** Levenshtein distance (insertions, deletions, substitutions) between two short strings. */
export function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

function companyOf(name) {
  // Strip a leading "The " first — 'The Media Grid' and 'The Brave' are unrelated companies
  // that both start with this generic article, so without stripping it, the first-word
  // comparison below would treat them as the same company and silently miss a genuine
  // cert-mismatch between their domains instead of warning about it.
  return (name ?? '').replace(/^the\s+/i, '').split(/[\s(/]/)[0].toLowerCase()
}

// Strips scheme, path, query and case: 'https://Google.com/x' → 'google.com'.
// Comma is also a terminator here, not just slash/query/hash/whitespace: a bare
// domain never legitimately contains one, and OWNERDOMAIN/SUBDOMAIN/
// INVENTORYPARTNERDOMAIN below pass this function their ENTIRE raw value
// unsplit (unlike a record's domain field, already comma-split by its caller,
// or MANAGERDOMAIN's domainPart, already split off before its optional
// ',COUNTRY' suffix). Without this, a value like
// 'OWNERDOMAIN=example.com, some note' (a comma typo, or CONTACT-style
// trailing text) silently became the domain 'example.com,' — WITH the
// trailing comma attached, since nothing after it stopped the split at
// comma — which still passes DOMAIN_REGEX validation below (checked via
// `.split(',')[0]`, which only validates, never corrects outValue itself)
// and was written into the cleaned output and `variables` completely
// unflagged, with the rest of the value silently dropped.
function toBareDomain(value) {
  const schemeStripped = value.trim().replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '')
  return schemeStripped.split(/[/?#\s,]/)[0].toLowerCase()
}

// Invisible Unicode spaces removed from the whole file before validation (see the
// comment inside validateAdsTxt). Exported so the editor's fix guards compare a line
// with issue.original after the same cleanup, not the raw line that still has them.
const INVISIBLE_SPACES = /[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]/g
// Characters of no width at all: they come along when an ID is copied from an e-mail or
// a web page, and crawlers don't trim them the way they trim spaces.
const ZERO_WIDTH = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g
export function stripInvisibleSpaces(text) {
  return text.replace(INVISIBLE_SPACES, '').replace(ZERO_WIDTH, '')
}

const RELATIONSHIP_WORD = /DIRECT|RESELLER/gi
const RECORD_START = /[a-z0-9][a-z0-9.-]{0,252}\.[a-z]{2,24}\s{0,20},\s{0,20}[^,\s]{1,200}\s{0,20},\s{0,20}(?:DIRECT|RESELLER)(?:[\s,]{1,20}[0-9a-f]{16})?/gi

// The records of a line on which the breaks between them got lost, as separate lines, or
// null for a line with one record. Everything between two records stays with the first
// of them, so nothing is lost.
function splitMergedRecords(body) {
  if ((body.match(RELATIONSHIP_WORD) ?? []).length < 2) return null
  const starts = Array.from(body.matchAll(RECORD_START), m => m.index)
  if (starts.length < 2) return null
  starts[0] = 0
  return starts.map((start, i) => body.slice(start, starts[i + 1]).replace(/[\s,;]+$/, ''))
}

export function validateAdsTxt(content) {
  // Strip every invisible Unicode space character, not just the BOM (U+FEFF).
  // Any of these at the very start of a line is already harmless — each line
  // below is trimmed, and JS's trim() treats all of them as whitespace — but
  // one ANYWHERE ELSE in the file (e.g. two app-ads.txt exports pasted together
  // without a newline between them, or one reintroduced mid-domain by a lossy
  // copy/paste from a PDF/word processor that silently turns a plain space into
  // U+00A0 NBSP) is invisible yet still a real character. toBareDomain's
  // `.split(/[\/?#\s]/)` below treats ANY of them as a separator too —
  // they're all part of JS regex `\s`, not just U+FEFF — silently truncating a
  // domain at that point — e.g. "exa<NBSP>mple.com" became the domain "exa",
  // reported as "Invalid domain 'exa'" with no hint that an invisible character,
  // not a typo, caused it. (U+2028/U+2029 are included too: they aren't treated
  // as line breaks by the line-splitting below, but they are part of `\s`.)
  const rawLines = content.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  content = stripInvisibleSpaces(content)
  // Normalize CRLF / lone CR so Windows-edited files don't produce mixed line endings in the output.
  const lines = content.split(/\r\n?|\n/)
  const correctedLines = []
  const outputLineStatuses = []
  const issues = []
  const inputLineIssues = new Map()
  const seenRecords = new Set()
  const seenDomains = new Set()
  const seenVariableLines = new Set()
  // Per-country MANAGERDOMAIN tracking ('' = global/no-country) — spec allows
  // at most one MANAGERDOMAIN per country plus at most one global entry,
  // unlike OWNERDOMAIN's single flat value, which already warns on a second,
  // conflicting declaration below.
  const seenManagerDomains = new Map()
  const records = []
  const changes = []   // before → after for every transformed line
  const variables = {}
  // See MULTI_VALUE_VARIABLES above — every distinct value seen for CONTACT/SUBDOMAIN/
  // INVENTORYPARTNERDOMAIN, in order, so compareSnapshots can diff them as a set instead
  // of comparing only the last-parsed line's value (which `variables` holds).
  const multiValues = { CONTACT: [], SUBDOMAIN: [], INVENTORYPARTNERDOMAIN: [] }
  let totalRecords = 0
  let keptRecords = 0
  let duplicatesRemoved = 0
  let certsAdded = 0
  let directCount = 0
  let resellerCount = 0

  const pushIssue = (issue) => {
    issues.push(issue)
    if (issue.lineNumber > 0) {
      inputLineIssues.set(
        issue.lineNumber,
        worstOf(inputLineIssues.get(issue.lineNumber), issue.severity)
      )
    }
  }

  lines.forEach((line, idx) => {
    const lineNumber = idx + 1
    const stripped = line.trim()

    if (!stripped || stripped.startsWith('#')) {
      correctedLines.push(line)
      outputLineStatuses.push(null)
      return
    }

    // Per IAB spec a '#' anywhere starts a comment. Parse only the part before it and
    // re-attach the comment to the cleaned line so annotations survive.
    const hashIdx = stripped.indexOf('#')
    const body = hashIdx === -1 ? stripped : stripped.slice(0, hashIdx).trim()
    const inlineComment = hashIdx === -1 ? '' : ' ' + stripped.slice(hashIdx)

    const zeroWidth = rawLines[idx].split('#')[0].match(ZERO_WIDTH)
    if (zeroWidth) {
      const code = zeroWidth[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')
      pushIssue({
        severity: 'warning', lineNumber,
        message: `The line has an invisible character (U+${code}), so buyers may not recognise its domain or ID.`,
        original: stripped,
        suggestion: `Change to: ${stripped}`
      })
    }

    // BUG-03 FIX: Variable declarations only when '=' appears before first comma (or no comma at all).
    // Previously, records like "foo.com, 1234=abc, DIRECT" would incorrectly route here.
    const firstComma = body.indexOf(',')
    const firstEquals = body.indexOf('=')
    if (
      firstEquals !== -1 &&
      (firstComma === -1 || firstEquals < firstComma) &&
      !body.startsWith('http')
    ) {
      const varName = body.slice(0, firstEquals).trim().toUpperCase()
      const value = body.slice(firstEquals + 1).trim()

      if (!SUPPORTED_VARIABLES.has(varName)) {
        pushIssue({
          severity: 'warning', lineNumber,
          message: `Unsupported variable '${varName}'.`,
          original: stripped,
          suggestion: `Valid variables: ${[...SUPPORTED_VARIABLES].sort().join(', ')}`
        })
        correctedLines.push(line)
        outputLineStatuses.push('warning')
        return
      }

      // *DOMAIN variables must be a bare lowercase domain — strip scheme/path/case silently,
      // same as we do for record domains, and only raise an issue if it's still malformed.
      // Note: this must run even when `value` is empty ('OWNERDOMAIN=' with nothing after
      // the '=') — an empty value is just as malformed as any other non-domain text, but a
      // truthiness guard here used to skip the whole block for it, silently accepting the
      // line with zero issues raised (not even "doesn't look like a valid domain") instead
      // of falling through to the `!domainOnly` branch below, which already handles it.
      let outValue = value
      if (DOMAIN_VARIABLES.has(varName)) {
        // MANAGERDOMAIN may carry an optional ISO 3166-1 alpha-2 country: 'manager.com,US'.
        const [domainPart, countryPart] = varName === 'MANAGERDOMAIN' ? value.split(/,(.*)/s) : [value]
        outValue = toBareDomain(domainPart)
        if (countryPart !== undefined) {
          const country = countryPart.trim().toUpperCase()
          if (!/^[A-Z]{2}$/.test(country)) {
            pushIssue({
              severity: 'error', lineNumber,
              message: `MANAGERDOMAIN country '${countryPart.trim()}' is not a 2-letter ISO country code.`,
              original: stripped,
              suggestion: `Use the form MANAGERDOMAIN=manager.com,US — or drop the country for a global manager.`
            })
          }
          outValue = `${outValue},${country}`
        }
        const domainOnly = outValue.split(',')[0]
        if (!domainOnly || !DOMAIN_REGEX.test(domainOnly)) {
          pushIssue({
            severity: 'error', lineNumber,
            message: `${varName} value '${value}' doesn't look like a valid domain.`,
            original: stripped,
            suggestion: `Use a bare domain such as 'example.com' — no scheme, path, spaces, or port.`
          })
        } else if (varName === 'OWNERDOMAIN') {
          // Flag a second OWNERDOMAIN line only now that we know THIS line's value
          // actually parses as a valid domain — this check used to run unconditionally
          // before the validity check above, so a malformed second line (a typo, stray
          // text instead of a domain) got BOTH this "multiple declarations" warning AND
          // the "doesn't look like a valid domain" error for the exact same line, with a
          // misleading "remove this line" suggestion piled on top of the real fix
          // needed. MANAGERDOMAIN's analogous conflict check right below already guards
          // against this the same way.
          if (variables[varName] && variables[varName] !== domainOnly) {
            pushIssue({
              severity: 'warning', lineNumber,
              message: `Multiple OWNERDOMAIN declarations — only one is allowed per spec.`,
              original: stripped,
              suggestion: `Remove this line and keep only one OWNERDOMAIN declaration.`
            })
          }
        } else if (varName === 'MANAGERDOMAIN') {
          // Same "conflicting second declaration" check OWNERDOMAIN already has above,
          // just keyed per country — a second MANAGERDOMAIN for the SAME country (or a
          // second global one, countryKey '') with a DIFFERENT domain is a spec
          // violation that silently went unflagged; different countries legitimately
          // each get their own line and must stay unaffected by this check.
          const countryKey = countryPart !== undefined ? countryPart.trim().toUpperCase() : ''
          const prevDomain = seenManagerDomains.get(countryKey)
          if (prevDomain !== undefined && prevDomain !== domainOnly) {
            pushIssue({
              severity: 'warning', lineNumber,
              message: countryKey
                ? `Multiple MANAGERDOMAIN declarations for country '${countryKey}' — only one is allowed per spec.`
                : `Multiple global MANAGERDOMAIN declarations (without a country) — only one is allowed per spec.`,
              original: stripped,
              suggestion: countryKey
                ? `Remove this line and keep only one MANAGERDOMAIN=...,${countryKey} declaration.`
                : `Remove this line and keep only one global MANAGERDOMAIN declaration (without a country).`
            })
          }
          seenManagerDomains.set(countryKey, domainOnly)
        }
      }

      // CONTACT: the IAB spec allows an email, phone number, contact-form link or "other
      // suitable means", so only an empty value is an error; text that looks like none of
      // the usual forms is a warning (likely a typo or a placeholder left in the file).
      if (varName === 'CONTACT') {
        if (!value) {
          pushIssue({
            severity: 'error', lineNumber,
            message: 'CONTACT has no value.',
            original: stripped,
            suggestion: 'Add a way to reach you, e.g. CONTACT=adops@example.com or CONTACT=https://example.com/contact — or remove the line.'
          })
        } else if (!looksLikeContact(value)) {
          pushIssue({
            severity: 'warning', lineNumber,
            message: `CONTACT value '${value}' doesn't look like an email, URL or phone number.`,
            original: stripped,
            suggestion: 'Use something buyers can act on, e.g. CONTACT=adops@example.com, CONTACT=https://example.com/contact or CONTACT=+1 555 0100.'
          })
        }
      }

      const corrected = `${varName}=${outValue}`
      // Exact repeats (same variable + value) carry no information — drop them like duplicate records.
      if (seenVariableLines.has(corrected)) {
        pushIssue({
          severity: 'duplicate', lineNumber,
          message: `Duplicate removed: ${corrected}.`,
          original: stripped,
          suggestion: null
        })
        changes.push({ lineNumber, original: stripped, cleaned: null, type: 'duplicate' })
        duplicatesRemoved++
        return
      }
      seenVariableLines.add(corrected)
      variables[varName] = outValue
      if (MULTI_VALUE_VARIABLES.has(varName)) multiValues[varName].push(outValue)
      correctedLines.push(corrected + inlineComment)
      // Same rule records use below (worstLineSeverity ?? corrected-fallback): an error/warning
      // already raised for this line (invalid domain value, "Multiple OWNERDOMAIN declarations",
      // a MANAGERDOMAIN country conflict, a bad MANAGERDOMAIN country code) must win over a mere
      // text-changed "corrected" marker, or be shown at all when the text happens not to change —
      // otherwise the Cleaned Output panel's gutter stayed blank for a line the Issues panel (and
      // the Input panel's own gutter, which reads inputLineIssues directly) was flagging as broken.
      outputLineStatuses.push(inputLineIssues.get(lineNumber) ?? (corrected !== body ? 'corrected' : null))
      // Same rule as records below: a normalized variable (OWNERDOMAIN=https://Example.com/x ->
      // OWNERDOMAIN=example.com) belongs in the Changes panel, unless the line still carries an
      // error and needs the user's attention in the Issues panel instead.
      if (corrected !== body && inputLineIssues.get(lineNumber) !== 'error') {
        changes.push({ lineNumber, original: stripped, cleaned: corrected + inlineComment, type: 'corrected' })
      }
      return
    }

    // Data records
    totalRecords++

    const merged = splitMergedRecords(body)
    if (merged) {
      pushIssue({
        severity: 'error', lineNumber,
        message: `${merged.length} records on one line — buyers read at most the first one.`,
        original: stripped,
        suggestion: `Change to: ${merged.join('\n')}${inlineComment}`
      })
      correctedLines.push(line)
      outputLineStatuses.push('error')
      return
    }

    let extensionData = ''
    let mainPart = body
    if (body.includes(';')) {
      const semiIdx = body.indexOf(';')
      mainPart = body.slice(0, semiIdx)
      extensionData = body.slice(semiIdx)
    }

    const parts = mainPart.split(',').map(p => p.trim())

    if (parts.length < 3) {
      pushIssue({
        severity: 'error', lineNumber,
        message: `Invalid format — needs at least 3 fields (domain, publisher_id, relationship), got ${parts.length}.`,
        original: stripped,
        suggestion: `Example: google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0`
      })
      correctedLines.push(line)
      outputLineStatuses.push('error')
      return
    }

    const domain = toBareDomain(parts[0])
    // BUG-02 FIX: Preserve original publisher ID case in output; lowercase only for comparison.
    const publisherIdRaw = parts[1]
    const publisherIdLower = publisherIdRaw.toLowerCase()
    const relationship = parts[2].toUpperCase()
    // BUG-04 FIX: Normalize cert ID to lowercase throughout.
    const rawCertLower = parts[3] ? parts[3].trim().toLowerCase() : ''

    // Pre-fill cert for dedup so that "record without cert" and "same record with cert"
    // are correctly treated as duplicates (previously they'd get different keys).
    const knownCert = DOMAIN_TO_CERT[domain] ?? ''
    const certForDedup = rawCertLower || knownCert

    // BUG-01 FIX: Include relationship in duplicate key.
    // Previously DIRECT and RESELLER for the same domain/publisher were wrongly merged.
    const recordKey = `${domain}|${publisherIdLower}|${relationship}|${certForDedup}`
    if (seenRecords.has(recordKey)) {
      pushIssue({
        severity: 'duplicate', lineNumber,
        message: `Duplicate removed: ${domain}, ${publisherIdRaw}, ${relationship}${certForDedup ? ', ' + certForDedup : ''}.`,
        original: stripped,
        suggestion: null
      })
      changes.push({ lineNumber, original: stripped, cleaned: null, type: 'duplicate' })
      duplicatesRemoved++
      return
    }
    seenRecords.add(recordKey)

    const lineIssues = []
    let certId = rawCertLower

    if (parts.length > 4) {
      lineIssues.push({
        severity: 'warning', lineNumber,
        message: `Extra fields removed: '${parts.slice(4).join(', ')}' — records allow at most 4 fields.`,
        original: stripped,
        suggestion: `Put extension data after a semicolon (e.g. '...; extra') or move notes into a '#' comment.`
      })
    }
    let certWasFilled = false

    if (!DOMAIN_REGEX.test(domain)) {
      lineIssues.push({
        severity: 'error', lineNumber,
        message: `Invalid domain '${domain}'.`,
        original: stripped,
        suggestion: `Check for typos, invalid characters, or missing TLD (e.g. 'google.com' not 'google').`
      })
    }

    const likelyDomain = DOMAIN_TO_CERT[domain] ? null : knownDomainTypo(domain)
    if (likelyDomain) {
      // If the line's own cert belongs to a different company than the guessed domain, the
      // line may really be for that other network (e.g. „unrulymedia.com.com” carrying
      // PulsePoint's cert). Auto-fixing the domain would then chain into a second „fix” of
      // the cert, so point it out and let the user decide instead.
      const certOwner = VALID_CA_IDS[rawCertLower]
      const guessedOwner = VALID_CA_IDS[DOMAIN_TO_CERT[likelyDomain]]
      const conflicting = certOwner && guessedOwner && companyOf(certOwner) !== companyOf(guessedOwner)
      lineIssues.push({
        severity: 'warning', lineNumber,
        message: conflicting
          ? `'${domain}' looks like a typo of ${likelyDomain}, but its cert belongs to ${certOwner}.`
          : `'${domain}' looks like a typo of ${likelyDomain}.`,
        original: stripped,
        suggestion: conflicting
          ? `Check which ad system this line is for: ${likelyDomain} uses ${guessedOwner}'s cert, the line carries ${certOwner}'s.`
          : `Change to: ${likelyDomain}${stripped.slice(stripped.indexOf(','))}`
      })
    }

    if (SHUT_DOWN_NETWORKS[domain]) {
      lineIssues.push({
        severity: 'warning', lineNumber,
        message: `${domain}: ${SHUT_DOWN_NETWORKS[domain]}`,
        original: stripped,
        suggestion: `Remove this line — nobody buys through this network any more, and stale lines make the file harder to audit.`
      })
    }

    if (!publisherIdRaw.trim()) {
      lineIssues.push({
        severity: 'error', lineNumber,
        message: `Empty publisher account ID (field 2).`,
        original: stripped,
        suggestion: `Add the publisher account ID provided by the ad network.`
      })
    } else if (/\s/.test(publisherIdRaw)) {
      lineIssues.push({
        severity: 'warning', lineNumber,
        message: `Publisher account ID '${publisherIdRaw}' contains whitespace.`,
        original: stripped,
        suggestion: `Seller IDs never contain spaces — did you mean '${publisherIdRaw.replace(/\s+/g, '')}'?`
      })
    }

    if (relationship !== 'DIRECT' && relationship !== 'RESELLER') {
      const lower = parts[2].toLowerCase()
      // Check 'indirect'/'resell' before the bare 'direct' substring — 'indirect' contains
      // 'direct' as a substring, so a naive direct-first check would guess the opposite of
      // what the word means (an indirect relationship is exactly what RESELLER represents).
      const guess = lower.includes('indirect') || lower.includes('resell')
        ? 'RESELLER'
        : lower.includes('direct') ? 'DIRECT' : null
      // A missing comma between relationship and cert ID (e.g. real publisher data seen
      // in the wild: 'smaato.com, 123, RESELLER 07bcf65f187117b4') packs a real, recoverable
      // cert ID into this same malformed field. Without extracting it, the suggestion below
      // used only `certId` (sourced from a separate parts[3], which doesn't exist on a line
      // like this) and silently dropped a cert ID the file clearly had, instead of carrying
      // it over like the sibling cert-mismatch suggestion a few lines below already does.
      const embeddedCert = parts[2].split(/\s+/).find(t => /^[0-9a-f]{16}$/i.test(t))
      const suggestedCert = certId || (embeddedCert ? embeddedCert.toLowerCase() : '')
      lineIssues.push({
        severity: 'error', lineNumber,
        message: `Invalid relationship '${relationship}' — must be DIRECT or RESELLER.`,
        original: stripped,
        // Must carry extensionData/inlineComment along, same as the cert-mismatch
        // suggestion a few lines below — without them, clicking "Apply fix" in
        // App.jsx's handleApplyFix (which replaces the whole line verbatim with
        // this suggestion's "Change to: " text) silently deleted any extension
        // data after a ';' or inline '#' comment that line had, instead of just
        // fixing the relationship field.
        suggestion: guess
          ? `Change to: ${domain}, ${publisherIdRaw}, ${guess}${suggestedCert ? ', ' + suggestedCert : ''}${extensionData}${inlineComment}`
          : `Replace '${parts[2]}' with either DIRECT or RESELLER.`
      })
    } else {
      if (relationship === 'DIRECT') directCount++
      else resellerCount++
    }

    if (certId) {
      // Stricter validation: TAG cert IDs must be exactly 16 lowercase hex characters.
      if (!TAG_CERT_REGEX.test(certId)) {
        // Real files often carry a valid cert with stray characters around it: a trailing
        // dot, a leading dash, a note in brackets, another number after a space. When a
        // 16-hex-character ID is in there, offer the cleaned line; a worded note moves into
        // a '#' comment so it isn't lost.
        const embedded = certId.match(/(?:^|[^0-9a-f])([0-9a-f]{16})(?![0-9a-f])/)
        const leftover = embedded ? certId.replace(embedded[1], ' ').replace(/[()[\]\-.,;:\s]+/g, ' ').trim() : ''
        const note = leftover && /[a-z]{3}/i.test(leftover) && !inlineComment ? ` # ${leftover}` : ''
        // A hex ID one or two characters short or long of this ad system's own cert is a
        // copy slip (real files carry rubiconproject.com …a5580 and inmobi.com …ca9d0), so
        // offer that cert. Only this domain's cert: never one of another company.
        const nearKnown = !embedded && knownCert && /^[0-9a-f]{12,20}$/.test(certId) && editDistance(certId, knownCert) <= 2
        const fixCert = embedded ? embedded[1] : nearKnown ? knownCert : null
        lineIssues.push({
          severity: 'error', lineNumber,
          message: embedded
            ? `Cert ID '${certId}' has extra characters around the ID ${embedded[1]}.`
            : nearKnown
              ? `Cert ID '${certId}' is invalid — it looks like ${domain}'s cert ${knownCert} with ${certId.length < 16 ? 'characters missing' : 'extra characters'}.`
              : `Cert ID '${certId}' is invalid — TAG cert IDs must be exactly 16 lowercase hex characters.`,
          original: stripped,
          suggestion: fixCert
            ? `Change to: ${domain}, ${publisherIdRaw}, ${relationship}, ${fixCert}${extensionData}${inlineComment}${embedded ? note : ''}`
            : `Verify the cert ID with your ad network or remove it if uncertain.`
        })
      } else if (
        knownCert && certId !== knownCert && VALID_CA_IDS[certId] &&
        companyOf(VALID_CA_IDS[certId]) !== companyOf(VALID_CA_IDS[knownCert])
      ) {
        // The cert is real but belongs to a different company than this ad system — almost
        // always a copy-paste slip from a neighbouring line.
        lineIssues.push({
          severity: 'warning', lineNumber,
          message: `Cert ID '${certId}' belongs to ${VALID_CA_IDS[certId]}, but ${domain} uses ${knownCert} (${VALID_CA_IDS[knownCert]}).`,
          original: stripped,
          suggestion: `Change to: ${domain}, ${publisherIdRaw}, ${relationship}, ${knownCert}${extensionData}${inlineComment}`
        })
      } else if (knownCert && !VALID_CA_IDS[certId] && hexDistance(certId, knownCert) <= 2) {
        // One or two characters off the cert this ad system uses — a typo, not another
        // company's cert. Real publisher files contain exactly these (…fa1 for google.com's …fa0).
        lineIssues.push({
          severity: 'warning', lineNumber,
          message: `Cert ID '${certId}' looks like a typo of ${domain}'s cert ${knownCert} (${VALID_CA_IDS[knownCert]}).`,
          original: stripped,
          suggestion: `Change to: ${domain}, ${publisherIdRaw}, ${relationship}, ${knownCert}${extensionData}${inlineComment}`
        })
      } else if (!VALID_CA_IDS[certId]) {
        lineIssues.push({
          severity: 'warning', lineNumber,
          message: `Cert ID '${certId}' not found in known TAG registry — may still be valid.`,
          original: stripped,
          suggestion: `Verify this cert ID with the ad network directly.`
        })
      }
    } else if (knownCert) {
      certId = knownCert
      certWasFilled = true
      certsAdded++
      lineIssues.push({
        severity: 'filled', lineNumber,
        message: `Cert ID added: ${knownCert} — ${VALID_CA_IDS[knownCert]}.`,
        original: stripped,
        suggestion: null
      })
    }

    lineIssues.forEach(i => pushIssue(i))

    const worstLineSeverity = lineIssues.reduce((w, i) => worstOf(w, i.severity), null)

    // Network Coverage should only count a network as "present" when this line is
    // actually usable — a record with an error (invalid relationship, empty publisher
    // ID, malformed cert) wouldn't be honored by the ad network, so marking it ✓ here
    // would hide a broken entry behind a false "covered" status, and the coverage grid
    // wouldn't offer the user a way to fix it (only "missing" entries are clickable).
    if (worstLineSeverity !== 'error') seenDomains.add(domain)

    const wasCorrected = !certWasFilled && (
      parts[0] !== domain ||
      parts[2] !== relationship ||
      (parts[3] && parts[3].trim() !== certId) ||
      // A trailing comma with nothing after it (e.g. 'foo.com, 1, DIRECT,') makes parts[3]
      // an empty string — falsy, so the check above never runs — yet recordParts below only
      // pushes certId when it's truthy, so the empty 4th field is silently dropped from the
      // output. Without this clause, that dropped comma changed cleanedLine but was never
      // flagged 'corrected' in outputLineStatuses or recorded in the Changes diff below.
      (parts.length === 4 && !certId) ||
      parts.length > 4
    )

    keptRecords++
    // BUG-02 FIX: Use publisherIdRaw (original case) in output, not lowercased version.
    // Field order here — domain, publisherId, relationship, certId — also
    // appears in output.js's sortRecordsForExport, which must stay in sync
    // with it (or with whatever order this ever changes to).
    const recordParts = [domain, publisherIdRaw, relationship]
    if (certId) recordParts.push(certId)
    const cleanedLine = recordParts.join(', ') + extensionData + inlineComment
    correctedLines.push(cleanedLine)
    outputLineStatuses.push(worstLineSeverity ?? (wasCorrected ? 'corrected' : null))

    if (certWasFilled) {
      changes.push({ lineNumber, original: stripped, cleaned: cleanedLine, type: 'cert-added' })
    } else if (wasCorrected && worstLineSeverity !== 'error') {
      // A line can need text normalization (domain casing, relationship casing) AND
      // carry a real error (e.g. invalid relationship) at the same time. Without this
      // guard it was counted in the "N normalized" pill and listed in the Changes diff
      // as if auto-cleaned, even though it's still broken and needs the user's attention
      // via the Issues panel instead — same reasoning as seenDomains' error guard above.
      changes.push({ lineNumber, original: stripped, cleaned: cleanedLine, type: 'corrected' })
    }

    records.push({ domain, publisherId: publisherIdRaw, relationship, certId, extensions: extensionData, lineNumber })
  })

  // BUG-05 FIX: Use lineNumber -1 (not 0) so the "Line 0" label never renders in the UI.
  if (totalRecords === 0 && Object.keys(variables).length === 0) {
    pushIssue({
      severity: 'error', lineNumber: -1,
      message: 'File contains no valid data records or variable declarations.',
      original: '',
      suggestion: `Each record should follow: domain.com, PUBLISHER_ID, DIRECT|RESELLER[, CERT_ID]`
    })
  } else if (!variables.OWNERDOMAIN) {
    // IAB Tech Lab recommends declaring OWNERDOMAIN on every app-ads.txt file, even when it
    // matches the hosting domain, so buyers can verify inventory ownership without a mismatch.
    pushIssue({
      severity: 'warning', lineNumber: -1,
      message: 'No OWNERDOMAIN declared.',
      original: '',
      suggestion: `IAB Tech Lab recommends adding OWNERDOMAIN=yourdomain.com (near the top, one line) even if it's the same domain this file is hosted on — it lets buyers verify you control the inventory and avoids requests being filtered over identity mismatches. If a separate company manages your ad stack, also add MANAGERDOMAIN=theirdomain.com.`
    })
  }

  return {
    cleanedContent: correctedLines.join('\n'),
    outputLineStatuses,
    inputLineIssues,
    issues,
    records,
    changes,
    variables,
    // Spec allows MANAGERDOMAIN to appear once per country plus once globally (see
    // seenManagerDomains above) — `variables.MANAGERDOMAIN` only keeps whichever line was
    // parsed LAST, silently discarding every other country's value. compareSnapshots needs
    // the full per-country picture to diff MANAGERDOMAIN correctly instead of comparing that
    // single last-wins string.
    managerDomainsByCountry: Object.fromEntries(seenManagerDomains),
    // See MULTI_VALUE_VARIABLES above — same reasoning as managerDomainsByCountry, for
    // CONTACT/SUBDOMAIN/INVENTORYPARTNERDOMAIN, which may also legitimately repeat.
    multiValues,
    stats: {
      totalRecords,
      keptRecords,
      errors: issues.filter(i => i.severity === 'error').length,
      warnings: issues.filter(i => i.severity === 'warning').length,
      duplicatesRemoved,
      certsAdded,
      directCount,
      resellerCount,
    },
    coverage: {
      present: TOP_NETWORKS.filter(n => seenDomains.has(n.domain)),
      missing: TOP_NETWORKS.filter(n => !seenDomains.has(n.domain)),
    }
  }
}

// Compares two app-ads.txt snapshots by record identity (domain + publisher ID + relationship),
// not by line position — matching how tools like ads.txt Guru / programmatic.expert report
// "sellers added/dropped" between crawls, since record order in the file carries no meaning.
//
// A single domain|publisherId|relationship triple can legitimately have more than one record
// (e.g. the same seat listed under two different cert-bearing SSP accounts) — validateAdsTxt's
// own dedup key includes certId precisely so these are kept apart. Grouping by triple below
// (instead of a plain `new Map(records.map(r => [keyOf(r), r]))`, which would let the later
// record silently overwrite the earlier one at the same key) keeps every record visible so none
// of them can vanish before the diff even starts.
export function compareSnapshots(oldContent, newContent) {
  const oldResult = validateAdsTxt(oldContent || '')
  const newResult = validateAdsTxt(newContent || '')

  const keyOf = (r) => `${r.domain}|${r.publisherId.toLowerCase()}|${r.relationship}`
  const groupByKey = (records) => {
    const map = new Map()
    for (const r of records) {
      const key = keyOf(r)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(r)
    }
    return map
  }
  const oldByKey = groupByKey(oldResult.records)
  const newByKey = groupByKey(newResult.records)

  const added = [], removed = [], certChanged = []
  let unchangedCount = 0
  const allKeys = new Set([...oldByKey.keys(), ...newByKey.keys()])
  for (const key of allKeys) {
    const oldRecs = oldByKey.get(key) || []
    const newRecs = newByKey.get(key) || []

    // Records whose certId is identical on both sides are unchanged — match those first
    // (by certId, not position) so that only the genuinely different ones are left to pair
    // up as cert changes or report as added/removed.
    const newByCert = new Map(newRecs.map(r => [r.certId || '', r]))
    const matchedCerts = new Set()
    for (const r of oldRecs) {
      const cert = r.certId || ''
      if (newByCert.has(cert) && !matchedCerts.has(cert)) {
        matchedCerts.add(cert)
        unchangedCount++
      }
    }
    const remainingOld = oldRecs.filter(r => !matchedCerts.has(r.certId || ''))
    const remainingNew = newRecs.filter(r => !matchedCerts.has(r.certId || ''))

    // Whatever doesn't match by cert is paired up in order as a cert change — this is what
    // keeps a plain single-record "cert X -> cert Y" edit reported as one certChanged entry
    // instead of a misleading removed+added pair. Any leftover beyond the shorter list is a
    // genuine addition or removal.
    const pairCount = Math.min(remainingOld.length, remainingNew.length)
    for (let i = 0; i < pairCount; i++) {
      certChanged.push({ before: remainingOld[i], after: remainingNew[i] })
    }
    for (let i = pairCount; i < remainingOld.length; i++) removed.push(remainingOld[i])
    for (let i = pairCount; i < remainingNew.length; i++) added.push(remainingNew[i])
  }

  // MANAGERDOMAIN and MULTI_VALUE_VARIABLES (CONTACT/SUBDOMAIN/INVENTORYPARTNERDOMAIN) are
  // excluded here and diffed separately below — oldResult.variables.MANAGERDOMAIN/
  // oldResult.variables.CONTACT etc. only hold whichever line was parsed LAST (see
  // validateAdsTxt), so a file with several lines for one of these would compare only the
  // last one here, silently missing a real edit to any earlier line (or reporting a change
  // that didn't actually happen, if the last-parsed line is unrelated to the one that changed).
  const varNames = new Set([...Object.keys(oldResult.variables), ...Object.keys(newResult.variables)])
  varNames.delete('MANAGERDOMAIN')
  for (const name of MULTI_VALUE_VARIABLES) varNames.delete(name)
  const variablesAdded = [], variablesRemoved = [], variablesChanged = []
  for (const name of varNames) {
    const before = oldResult.variables[name]
    const after = newResult.variables[name]
    if (before === undefined && after !== undefined) variablesAdded.push({ name, value: after })
    else if (before !== undefined && after === undefined) variablesRemoved.push({ name, value: before })
    else if (before !== after) variablesChanged.push({ name, before, after })
  }

  const countryKeys = new Set([
    ...Object.keys(oldResult.managerDomainsByCountry),
    ...Object.keys(newResult.managerDomainsByCountry),
  ])
  for (const countryKey of countryKeys) {
    const before = oldResult.managerDomainsByCountry[countryKey]
    const after = newResult.managerDomainsByCountry[countryKey]
    const name = countryKey ? `MANAGERDOMAIN (${countryKey})` : 'MANAGERDOMAIN (global)'
    if (before === undefined && after !== undefined) variablesAdded.push({ name, value: after })
    else if (before !== undefined && after === undefined) variablesRemoved.push({ name, value: before })
    else if (before !== after) variablesChanged.push({ name, before, after })
  }

  // CONTACT/SUBDOMAIN/INVENTORYPARTNERDOMAIN can have several independent lines at once
  // (unlike MANAGERDOMAIN, there's no natural per-line key to pair an old value with a new
  // one), so each is diffed as a set: a value present in only one snapshot is reported as
  // added/removed, never as a misleading "changed from X to Y" when X is still there.
  for (const name of MULTI_VALUE_VARIABLES) {
    const before = new Set(oldResult.multiValues[name])
    const after = new Set(newResult.multiValues[name])
    for (const value of after) if (!before.has(value)) variablesAdded.push({ name, value })
    for (const value of before) if (!after.has(value)) variablesRemoved.push({ name, value })
  }

  return {
    added, removed, certChanged,
    variablesAdded, variablesRemoved, variablesChanged,
    oldStats: oldResult.stats,
    newStats: newResult.stats,
    unchanged: unchangedCount,
  }
}

export function formatRecordLine(r) {
  return `${r.domain}, ${r.publisherId}, ${r.relationship}${r.certId ? ', ' + r.certId : ''}`
}

// Single 0–100 quality score for the file, so users can track improvement at a glance.
// Errors weigh most (records buyers will reject), then warnings, then duplicates.
export function computeHealthScore(stats) {
  if (!stats || stats.totalRecords === 0) return null
  const penalty =
    Math.min(stats.errors * 10, 60) +
    Math.min(stats.warnings * 3, 25) +
    Math.min(stats.duplicatesRemoved * 2, 15)
  const score = Math.max(0, 100 - penalty)
  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F'
  return { score, grade }
}
