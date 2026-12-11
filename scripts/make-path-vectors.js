'use strict'
// r5: erzeugt tests/vectors/r5-path-vectors.json (öffentliche Testvektoren für Desktop UND Android).
// Nur der öffentliche BIP39-Test-Seed „abandon ×11 about“ – nie echte Seeds verwenden.
// r23: Vorlagen mit seed:'electrum' (ElectrumSV-Standard) nutzen den öffentlichen Electrum-Testvektor
// (spesmilo/electrum 4.0.3, test_wallet_vertical.py test_electrum_seed_standard), gespeichert als „electrum:<wörter>“.
const fs = require('fs')
const path = require('path')
const d = require('../wallet-derive.cjs')
const p = require('../wallet-paths.cjs')
const BIP39_SEED = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const ELECTRUM_SEED = 'cycle rocket west magnet parrot shuffle foot correct salt library feed song'
function rows (pass, net) {
  const out = []
  p.TEMPLATES.forEach(function (t) {
    const SEED = t.seed === 'electrum' ? d.ELECTRUM_PREFIX + ELECTRUM_SEED : BIP39_SEED
    if (t.kind === 'single') {
      out.push({ template: t.id, path: t.path, address: t.path === 'kallubi' ? d.deriveKallubi(SEED, pass, net).address : d.deriveBip32(SEED, pass, t.path, net).address })
    } else {
      t.chains.forEach(function (c) {
        [0, 1, 199].forEach(function (i) {
          const pp = (t.base === 'm' ? 'm' : t.base) + '/' + c + '/' + i
          out.push({ template: t.id, path: pp, address: d.deriveBip32(SEED, pass, pp, net).address })
        })
      })
    }
  })
  return out
}
const data = {
  note: 'Öffentliche Testvektoren (BIP39-Test-Seed). Android muss für jede Zeile dieselbe Adresse liefern.',
  seed: BIP39_SEED,
  electrumSeed: ELECTRUM_SEED,
  electrumNote: 'Zeilen der Vorlage electrumStd: Electrum-Seed-Rechnung (PBKDF2, Salz „electrum“) mit electrumSeed.',
  sets: [
    { passphrase: '', network: 'main', rows: rows('', 'main') },
    { passphrase: '1234', network: 'main', rows: rows('1234', 'main'), comment: 'Extra-Wort/PIN, z. B. Centbee-PIN' },
    { passphrase: '', network: 'test', rows: rows('', 'test') }
  ]
}
const f = path.join(__dirname, '..', 'tests', 'vectors', 'r5-path-vectors.json')
if (process.argv.includes('--write')) { fs.writeFileSync(f, JSON.stringify(data, null, 2) + '\n'); console.log('geschrieben: ' + f) }
module.exports = { data }
