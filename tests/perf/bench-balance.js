'use strict'
/** Messung: Saldo einer „großen“ wiederhergestellten ElectrumSV-Wallet gegen die WoC-Attrappe (3 Anfragen/s, 429 darüber). */
require('../_helpers')
const { makeMockWoc } = require('./mock-woc')
const derive = require('../../wallet-derive.cjs')
const sweep = require('../../wallet-sweep.cjs')
const EL = 'electrum:cycle rocket west magnet parrot shuffle foot correct salt library feed song'
const RECV_USED = Number(process.env.RECV || 120), CHANGE_USED = Number(process.env.CHG || 60), FUNDED = Number(process.env.FUNDED || 40)
const t0 = Date.now()
const used = new Map(), utxos = new Map()
const recv = [], chg = []
for (let i = 0; i < RECV_USED; i++) { const a = derive.deriveBip32(EL, '', 'm/0/' + i, 'main').address; recv.push(a); used.set(a, 2) }
for (let i = 0; i < CHANGE_USED; i++) { const a = derive.deriveBip32(EL, '', 'm/1/' + i, 'main').address; chg.push(a); used.set(a, 2) }
const all = recv.concat(chg)
for (let i = 0; i < FUNDED; i++) { const a = all[(i * 7) % all.length]; utxos.set(a, [{ tx_hash: (i.toString(16).padStart(2, '0')).repeat(32), tx_pos: 0, value: 2587357 }]) }
const expected = Array.from(utxos.values()).flat().reduce((s, u) => s + u.value, 0)
console.log('Aufbau Attrappe:', Date.now() - t0, 'ms, erwartet', expected, 'sats')
async function main () {
  const mock = makeMockWoc({ used, utxos, latencyMs: Number(process.env.LAT || 150) })
  globalThis.fetch = mock.fetch
  const k0 = derive.deriveBip32(EL, '', 'm/0/0', 'main')
  const session = { id: 'bench', network: 'main', mnemonic: EL, passphrase: '', derivationPath: 'm/0/0', derivationMode: 'bip32', address: k0.address, priv: k0.priv }
  for (let run = 1; run <= Number(process.env.RUNS || 2); run++) {
    const s0 = Date.now(); const before = mock.stats.total; const r429 = mock.stats.r429
    let f
    // HIST=1: wie in der App lädt parallel der Verlauf (eigene Anfragen an denselben Datendienst)
    const hist = process.env.HIST ? require('../../wallet-history.cjs').historyAll(sweep.sessionAddresses(session).slice(0, 200), 'main', 20).catch((e) => e) : null
    try { f = await sweep.fundsForSession(session, {}) } catch (e) { f = { complete: false, errors: [e.message] } }
    if (hist) { const h = await hist; console.log('  Verlauf parallel:', h instanceof Error ? 'Fehler ' + h.message : h.length + ' Einträge') }
    console.log(`Lauf ${run}: ${((Date.now() - s0) / 1000).toFixed(1)} s, complete=${f.complete}, sats=${f.sats}, ok=${f.sats === expected}, Anfragen=${mock.stats.total - before}, 429=${mock.stats.r429 - r429}, Fehler=${JSON.stringify((f.errors || []).slice(0, 2))}`)
  }
  console.log('Anfragen je Art:', JSON.stringify(mock.stats.byKind))
}
main()
