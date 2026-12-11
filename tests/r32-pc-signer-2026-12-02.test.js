'use strict'
// R3 (Punkt 13): diese Tests prüfen den Mainnet-Pfad MIT eingeschaltetem Schalter; Schalter AUS → tests/r3-desktop-2026-12-03.test.js
process.env.KALLUBI_OFFLINE_MAINNET = '1'
/**
 * 2.12.2026 (Freigabe Kallubi): Offline senden auf Mainnet mit dem PC-Signer „kallubi-sign offline“.
 * Mainnet-Freigabe im gemeinsamen Bündel, keine Betragsgrenze, Gebühren-Obergrenze 0,001 BSV, Anfrage als Datei speichern,
 * Rundlauf Wallet → Signer → Wallet auf Mainnet mit unabhängiger Skriptprüfung (@bsv/sdk Spend). Nur Wegwerf-Schlüssel, kein Netz.
 */
require('./_helpers')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { P2PKH, Spend, Transaction } = require('@bsv/sdk')
const { secp256k1 } = require('@noble/curves/secp256k1.js')
const { sha256 } = require('@noble/hashes/sha2.js')
const off = require('../vendor/kallubi-offline/kallubi-offline.js')
const svc = require('../wallet-offline.cjs')
const pending = require('../wallet-pending.cjs')
const fee = require('../wallet-fee.cjs')

const ROOT = path.join(__dirname, '..')
const secretOf = (c, i) => sha256(new TextEncoder().encode('r32 mainnet throwaway/' + c + '/' + i))
const pkhOf = (c, i) => off.hash160(secp256k1.getPublicKey(secretOf(c, i), true))
const receive = Array.from({ length: 6 }, (_, i) => pkhOf(0, i))
const change = Array.from({ length: 6 }, (_, i) => pkhOf(1, i))
const SET = { network: 'mainnet', deviceId: off.computeDeviceId('mainnet', receive[0]), label: "m/44'/236'/0'", receive, change }
const keys = { derive: (c, i) => { const s = secretOf(c, i); return { secret: s, publicKey: secp256k1.getPublicKey(s, true) } } }
const addr = (pkh) => off.netAddressFromPkh(pkh, 'mainnet')
const TO = addr(off.hash160(secp256k1.getPublicKey(sha256(new TextEncoder().encode('r32 recipient')), true)))
const RAWS = new Map()
function coin (label, value, pkh) {
  const tx = { version: 1, inputs: [{ prevTxid: sha256(new TextEncoder().encode(label)), prevVout: 0, scriptSig: new Uint8Array(0), sequence: 0xffffffff }], outputs: [{ satoshis: BigInt(value), script: off.p2pkhScript(pkh) }], lockTime: 0 }
  const txid = off.txidOf(tx)
  RAWS.set(txid, off.bytesToHex(off.serializeTx(tx)))
  return { tx_hash: txid, tx_pos: 0, value, address: addr(pkh) }
}
function world (utxos) {
  const w = { utxos, posted: [], nets: [] }
  w.chain = {
    async balances (a, net) { w.nets.push(net); return new Map(a.map((x) => [x, w.utxos.filter((u) => u.address === x).reduce((s, u) => s + u.value, 0)])) },
    async utxosRaw (a, net) { w.nets.push(net); return w.utxos.filter((u) => u.address === a).map((u) => ({ tx_hash: u.tx_hash, tx_pos: u.tx_pos, value: u.value, height: 5 })) },
    async addressesUsed (a, net) { w.nets.push(net); return new Map(a.map((x) => [x, 0])) },
    async rawTx (txid, net) { w.nets.push(net); const r = RAWS.get(txid); if (!r) throw new Error('nicht gefunden'); return r }
  }
  w.broadcastRaw = async (raw, net) => { w.nets.push(net); w.posted.push(raw); return { txid: Transaction.fromHex(raw).id('hex') } }
  w.resolveUncertain = async (txid) => txid
  return w
}
const mk = (w) => { const s = svc.createOfflineService({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'kdw-r32-')), chain: w.chain, pending, fee, broadcastRaw: w.broadcastRaw, resolveUncertain: w.resolveUncertain, qr: async () => '' }); return s }
async function scanAll (s, purpose, frames) { let last; for (const f of frames) last = await s.scanFrame(purpose, f); return last }
function sign (frames) {
  const asm = new off.FrameAssembler(); frames.forEach((f) => asm.add(f))
  const m = off.decodeMessage(asm.message()); assert.equal(m.type, 2); assert.equal(m.request.network, 'mainnet')
  const r = off.signOfflineRequest(m.request, off.ownSetFrom(SET.receive, SET.change), keys, { deviceId: SET.deviceId })
  return { frames: off.splitIntoFrames(off.encodeResponse(r.response)), review: r.review }
}
function verifyScripts (raw, utxos) {
  const tx = Transaction.fromHex(raw)
  return tx.inputs.every((inp, inputIndex) => {
    const u = utxos.find((x) => x.tx_hash === inp.sourceTXID && x.tx_pos === inp.sourceOutputIndex)
    return new Spend({ sourceTXID: inp.sourceTXID, sourceOutputIndex: inp.sourceOutputIndex, sourceSatoshis: u.value, lockingScript: new P2PKH().lock(u.address), transactionVersion: tx.version, otherInputs: tx.inputs.filter((_, i) => i !== inputIndex), outputs: tx.outputs, unlockingScript: inp.unlockingScript, inputSequence: inp.sequence, inputIndex, lockTime: tx.lockTime }).validate()
  })
}

test('r32: Mainnet-Freigabe im Bündel; keine Betragsgrenze; Gebühren-Obergrenze 0,001 BSV', () => {
  assert.equal(off.MAINNET_ENABLED, true)
  assert.equal(off.limitsFor('mainnet').maxFeeSats, 100000n)
  assert.equal(off.limitsFor('mainnet').maxSendSats, 2100000000000000n)
  assert.equal(off.limitsFor('testnet').maxSendSats, 100000000n)
})

test('r32: Rundlauf auf Mainnet (mehrere Münzen, 30 BSV, Wechselgeld an eigene Adresse, Gebühr = Wallet-Regel), unabhängige Skriptprüfung, zweite Antwort = schon erledigt', async () => {
  pending.clearPending()
  const utxos = [coin('r32-a', 1500000000, receive[0]), coin('r32-b', 1200000000, receive[1]), coin('r32-c', 900000000, receive[2])]
  const w = world(utxos); const s = mk(w)
  assert.deepEqual(await s.setWalletNet('main'), { ok: true })
  const pr = await scanAll(s, 'pair', off.splitIntoFrames(off.encodeAddressSet(SET)))
  assert.equal(pr.complete, true); assert.equal(pr.preview.network, 'mainnet')
  const p = await s.pair(pr.token, 'PC-Signer'); assert.equal(p.ok, true)
  const prep = await s.prepare(p.signer.id, TO, '3000000000')
  assert.equal(prep.ok, true, JSON.stringify(prep))
  const rf = await s.requestFrames(prep.requestIdHex)
  assert.equal(rf.ok, true); assert.equal(rf.frames.length, prep.frameCount)
  const ans = sign(rf.frames)
  assert.equal(ans.review.fingerprint, prep.fingerprint)
  assert.equal(ans.review.inputs.length, 3)
  assert.equal(ans.review.fee, off.normalFeeSats(ans.review.txBytes))
  assert.equal(String(ans.review.fee), prep.fee)
  const chg = ans.review.outputs.find((o) => o.kind === 'change')
  assert.equal(chg.address, addr(change[0])); assert.equal(String(chg.satoshis), prep.change)
  const done = await scanAll(s, 'answer', ans.frames)
  assert.equal(done.complete, true, JSON.stringify(done))
  assert.equal(w.posted.length, 1)
  assert.ok(verifyScripts(w.posted[0], utxos), 'jede Eingabe besteht die unabhängige Skriptprüfung')
  assert.ok(w.nets.every((n) => n === 'main' || n === 'mainnet'), 'nur Mainnet wurde gefragt: ' + [...new Set(w.nets)].join(','))
  const again = await scanAll(s, 'answer', ans.frames)
  assert.equal(again.error, 'ALREADY_DONE')
  assert.equal((await s.requestFrames(prep.requestIdHex)).error, 'UNKNOWN_REQUEST', 'erledigte Anfrage kann nicht mehr gespeichert werden')
})

test('r32: Anfrage als Datei – nur offene Anfragen, nach Abbrechen weg; IPC, Preload und Knopf vorhanden; keine Geheimnisse', async () => {
  pending.clearPending()
  const utxos = [coin('r32-d', 50000, receive[0])]
  const w = world(utxos); const s = mk(w)
  await s.setWalletNet('main')
  const pr = await scanAll(s, 'pair', off.splitIntoFrames(off.encodeAddressSet(SET)))
  const p = await s.pair(pr.token, 'PC')
  const prep = await s.prepare(p.signer.id, TO, '10000')
  const rf = await s.requestFrames(prep.requestIdHex)
  for (const f of rf.frames) assert.match(f, /^[0-9A-Z $%*+\-./:]+$/)
  assert.equal((await s.requestFrames('00'.repeat(16))).error, 'UNKNOWN_REQUEST')
  await s.cancel(prep.requestIdHex)
  assert.equal((await s.requestFrames(prep.requestIdHex)).error, 'UNKNOWN_REQUEST')
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8')
  assert.match(main, /ipcMain\.handle\('offline:saveRequest', wrap\(/)
  assert.match(main, /properties: \['openDirectory', 'createDirectory'\]/)
  assert.match(fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8'), /offlineSaveRequest: function \(requestId\) \{ return call\('offline:saveRequest'/)
  assert.match(fs.readFileSync(path.join(ROOT, 'ui-offline.js'), 'utf8'), /'offSaveRequest'/)
})

test('r32: Gebühren-Obergrenze – eine Anfrage mit mehr als 0,001 BSV Gebühr signiert kein Signer', () => {
  const utxos = [coin('r32-e', 5000000, receive[0])]
  const built = off.buildOfflineRequest({ set: SET, utxos: utxos.map((u) => ({ txid: u.tx_hash, vout: 0, satoshis: BigInt(u.value), pkh: receive[0] })), payTo: TO, amount: 1000000n, feeRate: 'normal', changeIndex: 0 })
  const o = built.request.tx.outputs.find((x) => x.satoshis > 2000000n); o.satoshis -= 150000n
  assert.throws(() => off.signOfflineRequest(built.request, off.ownSetFrom(SET.receive, SET.change), keys), (e) => e.code === 'BLOCKED')
})

test('r32: Texte – Mainnet nennt den PC-Signer und das Passwort, DE und EN vollständig', () => {
  const S = (() => { const w = {}; require('node:vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'offline-strings.js'), 'utf8'), { window: w }); return w.OFFLINE_STRINGS })()
  for (const k of ['introMain', 'pairBodyMain', 'showBodyMain', 'answerBodyMain', 'namePhMain', 'saveRequest', 'saveRequestDone', 'saveRequestFail']) assert.ok(S[k] && S[k][0] && S[k][1], k)
  assert.match(S.introMain[0], /PC-Signer/); assert.match(S.introMain[1], /PC signer/)
  assert.match(S.showBodyMain[0], /kallubi-sign offline sign/)
  assert.match(S.disclaimerBodyMain[0], /Passwort des PC-Signers/)
  assert.doesNotMatch(S.disclaimerBodyMain[0], /PIN/)
})
