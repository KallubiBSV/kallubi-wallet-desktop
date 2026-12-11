/* Kallubi BSV Wallet r7 – Nutzerdaten (Adressbuch, zuletzt verwendet, Kauf-Verlauf): Zwischenspeicher im Fenster, Ablage verschlüsselt
   im Hauptprozess (wallet-userdata.cjs, je Wallet). Der Zwischenspeicher wird beim Entsperren gefüllt und beim Sperren geleert.
   Einmalige Übernahme der alten Klartext-Einträge aus localStorage: erst verschlüsselt schreiben + zurücklesen (Hauptprozess),
   DANN den Klartext löschen – und nur genau das, was übernommen wurde. Bei jedem Fehler bleibt der Klartext stehen. */
;(function (root) {
  'use strict'
  var KINDS = ['contacts', 'recent', 'swaps']
  var cache = { contacts: [], recent: [], swaps: [] }
  var owner = '', ready = false, status = 'locked', queue = Promise.resolve(), onError = null, onNotice = null
  var UD = {}
  function api () { return root.kallubi }
  function clone (v) { return JSON.parse(JSON.stringify(v)) }
  function legacyKeys (net) {
    net = net === 'test' ? 'test' : 'main'
    return { contacts: 'kallubi_contacts_v1_' + net, recent: 'kallubi_recent_addrs_' + net, swaps: 'kallubi_swaps_v1_' + net }
  }
  UD.legacyKeys = legacyKeys
  UD.setErrorHandler = function (fn) { onError = fn }
  UD.setNoticeHandler = function (fn) { onNotice = fn }
  UD.status = function () { return status }
  UD.ready = function () { return ready }
  UD.get = function (kind) { return ready && KINDS.indexOf(kind) >= 0 ? clone(cache[kind]) : [] }
  UD.clear = function () { cache = { contacts: [], recent: [], swaps: [] }; ready = false; status = 'locked'; owner = ''; queue = Promise.resolve() }
  UD.load = async function () {
    var r = await api().userdataLoad({ walletId: owner })
    cache = { contacts: r.contacts || [], recent: r.recent || [], swaps: r.swaps || [] }
    ready = true; status = r.status || 'ok'
    return r
  }
  /* Ersetzt eine Liste: sofort im Zwischenspeicher, dann (der Reihe nach) verschlüsselt speichern. Bei Fehler: neu laden + melden. */
  UD.set = function (kind, list) {
    if (!ready || KINDS.indexOf(kind) < 0) { if (onError) onError(new Error('USERDATA_IO')); return Promise.reject(new Error('USERDATA_IO')) }
    cache[kind] = clone(list)
    var mine = owner // eine verspätete Anfrage gehört zu der Wallet, für die sie gestellt wurde (der Hauptprozess prüft das)
    queue = queue.then(function () { return api().userdataSave({ walletId: mine, kind: kind, list: list }) }).then(function (saved) {
      if (ready && owner === mine && saved) cache[kind] = clone(saved)
    }).catch(function (e) {
      if (!ready || owner !== mine) return // inzwischen gesperrt/gewechselt: nichts mehr zu melden
      return UD.load().catch(function () {}).then(function () { if (onError) onError(e) })
    })
    return queue
  }
  function readLegacy (key) {
    var raw = null
    try { raw = root.localStorage.getItem(key) } catch (e) { return { present: false } }
    if (raw == null) return { present: false }
    try { var v = JSON.parse(raw); return Array.isArray(v) ? { present: true, ok: true, list: v } : { present: true, ok: false } } catch (e) { return { present: true, ok: false } }
  }
  /* Einmalige, sichere Übernahme (siehe oben). Gibt { migrated: bool, kept: [...] } zurück; wirft nie. */
  UD.migrateLegacy = async function (net, ownAddress) {
    var out = { migrated: false, error: null }
    try {
      var keys = legacyKeys(net)
      var L = { contacts: readLegacy(keys.contacts), recent: readLegacy(keys.recent), swaps: readLegacy(keys.swaps) }
      if (!L.contacts.present && !L.recent.present && !L.swaps.present) return out
      var payload = {
        contacts: L.contacts.ok ? L.contacts.list : [],
        recent: L.recent.ok ? L.recent.list : [],
        swaps: L.swaps.ok ? L.swaps.list : []
      }
      payload.walletId = owner
      var res = await api().userdataMigrate(payload)
      if (!res || res.ok !== true) return out
      // Erst jetzt (Datei geschrieben, zurückgelesen, verglichen) den Klartext entfernen – und nur, was übernommen wurde.
      if (L.contacts.ok) root.localStorage.removeItem(keys.contacts)
      if (L.recent.ok) root.localStorage.removeItem(keys.recent)
      if (L.swaps.ok) {
        var done = new Set(res.swapIds || [])
        var rest = L.swaps.list.filter(function (x) { return !(x && x.own === ownAddress && typeof x.id === 'string' && done.has(x.id)) })
        if (rest.length) root.localStorage.setItem(keys.swaps, JSON.stringify(rest)); else root.localStorage.removeItem(keys.swaps)
      }
      out.migrated = true
      await UD.load()
    } catch (e) { out.error = e }
    return out
  }
  /* Beim Entsperren: laden, dann (einmalig) migrieren. Scheitert das Laden, bleibt der Zwischenspeicher leer und gesperrt für Schreiben. */
  UD.onUnlock = async function (net, ownAddress, walletId) {
    UD.clear(); owner = String(walletId || '')
    try { await UD.load() } catch (e) { ready = false; status = 'error'; if (onError) onError(e); return { ok: false } }
    var first = status // Zustand beim ersten Laden (die Übernahme lädt danach neu und würde ihn überschreiben)
    var m = await UD.migrateLegacy(net, ownAddress)
    if (m.error && onError) onError(m.error)
    if (first === 'quarantined' && onNotice) onNotice('quarantined')
    return { ok: true, status: first, migrated: m.migrated }
  }
  root.UD = UD
  if (typeof module !== 'undefined' && module.exports) module.exports = UD
})(typeof window !== 'undefined' ? window : globalThis)
