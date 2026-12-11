/* Kallubi BSV Wallet r7 – Navigation wie Android r4 (Übersicht · Verlauf · Kaufen · Mehr), Kopfzeile mit Zurück-Pfeil und „Sperren“,
   gruppierte „Mehr“-Liste, Unterseiten (Sicherheit/Anzeige/Erweitert/Über, Hilfe, Rechtliches). Nur Anzeige/Bedienung über vorhandene
   Funktionen. Kein HTML-Einsetzen, kein Netzwerk, kein eigener IPC (außer dem vorhandenen openExternal). Wortlaut/Tokens: kallubi-shared-ux. */
;(function () {
  'use strict'
  function $ (id) { return document.getElementById(id) }
  function el (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e }
  // Symbole: Vorlage aus dem Dokument klonen (kein createElementNS nötig)
  function icon (id, cls) {
    var s = $('icProto').cloneNode(true); s.removeAttribute('id'); s.removeAttribute('hidden'); s.setAttribute('class', cls || 'ic'); s.setAttribute('aria-hidden', 'true')
    s.querySelector('use').setAttribute('href', '#' + id); return s
  }

  /* „Kaufen“-Tab: nur sichtbar, wenn der Schalter an ist (wie Android: Release erst nach Freigabe durch den Maintainer). Eine Stelle, ein Wert. */
  var FEATURE_BUY = true
  window.__r7Features = { buy: FEATURE_BUY }

  Object.assign(I18N.de, {
    swap: 'Kaufen', more: 'Mehr', lockShort: 'Sperren', back: 'Zurück',
    grpFeatures: 'FUNKTIONEN', grpSettings: 'EINSTELLUNGEN', grpInfo: 'INFO',
    mOffline: 'Offline senden', mOfflineD: 'Mit altem Handy signieren (Beta, Testnet)',
    mContacts: 'Adressbuch', mContactsD: 'Gespeicherte Empfänger',
    mVault: 'Spar-Tresor', mVaultD: 'BSV bis zu einem Datum sperren',
    mSecurity: 'Sicherheit', mSecurityD: 'Passwort, Auto-Sperre, erneut entsperren vor Senden',
    mBackup: 'Sicherung', mBackupD: 'Seed-Wörter, Wallet-Datei speichern/importieren',
    mDisplay: 'Anzeige', mDisplayD: 'Sprache, Textgröße, Privat-Modus',
    mAdvanced: 'Erweitert', mAdvancedOn: 'Erweiterter Modus an', mAdvancedOff: 'Erweiterter Modus aus',
    mSupport: 'Hilfe & Support', mSupportD: 'Antwort meist innerhalb von 24 h',
    mLegal: 'Rechtliches', mLegalD: 'Haftungshinweis, Quellcode',
    mAbout: 'Über Kallubi & Updates', mAboutD: 'Version, Prüfsumme',
    secSecurity: 'Sicherheit', secDisplay: 'Anzeige', secAdvanced: 'Erweitert', secAbout: 'Über Kallubi & Updates',
    setPrivacy: 'Privat-Modus', setPrivacyD: 'Blendet Saldo und Beträge aus (Auge auf der Übersicht).',
    spTitle: 'Hilfe & Support', spSub: 'Fragen, Probleme, Ideen',
    spReply: 'Antwort meist innerhalb von 24 h (Ein-Personen-Projekt)', spX: 'Auf X schreiben',
    spNote: 'Wir fragen nie nach deinen Seed-Wörtern oder deinem Passwort – nicht auf X, nicht per E-Mail, nicht im Chat. Wer danach fragt, ist ein Betrüger.',
    spFaq1T: 'Ich habe mein Passwort vergessen', spFaq1: 'Das Passwort lässt sich nicht zurücksetzen. Mit deinen Seed-Wörtern stellst du die Wallet wieder her und wählst ein neues Passwort („Ich habe schon eine Wallet“).',
    spFaq2T: 'Meine Zahlung erscheint nicht', spFaq2: 'Warte ein paar Minuten und drücke „Aktualisieren“. Prüfe die Transaktion im Explorer, bevor du erneut sendest.',
    spFaq3T: 'Wo ist meine Sicherung?', spFaq3: 'Mehr → Sicherung: Seed-Wörter anzeigen (mit Passwort) und die verschlüsselte Wallet-Datei speichern.',
    legalOpen: 'Rechtliches', legalSub: 'Haftungshinweis, Quellcode',
    legalIntro: 'Die Kallubi Wallet ist Open-Source-Software. Dies ist eine Beta-Version und wird dir so bereitgestellt, wie sie ist. Es geht um echtes Geld, deshalb lies bitte einmal diese Punkte. Sie ist nicht mit der BSV Association verbunden. Nichts in dieser App ist eine Finanz-, Rechts- oder Steuerberatung.',
    lg1T: 'Wie besehen, keine Gewährleistung', lg1: 'Die App wird „wie besehen“ ohne jede Gewährleistung bereitgestellt. Fehler sind möglich. Die Nutzung erfolgt ausschließlich auf eigenes Risiko. Soweit gesetzlich zulässig, haftet der Autor nicht für Verluste, auch nicht für verlorene, gestohlene oder nicht erreichbare Coins.',
    lg2T: 'Du hast die Schlüssel', lg2: 'Kallubi verwahrt nichts für dich (non-custodial). Deine Seed-Wörter und Schlüssel bleiben auf deinem Computer. Kallubi hat nie Zugriff auf deine Schlüssel oder dein Guthaben und kann nichts wiederherstellen, rückgängig machen oder sperren.',
    lg3T: 'Dein Seed liegt in deiner Verantwortung', lg3: 'Du allein bist für deine Seed-Wörter und dein Backup verantwortlich. Verlierst du sie und deinen Computer, sind die Coins endgültig weg. Gib sie niemandem weiter. Kallubi fragt nie danach.',
    lg4T: 'Transaktionen sind endgültig', lg4: 'Prüfe vor jedem Senden Adresse und Betrag. Netzwerkgebühren gehen an die Miner und werden nicht erstattet.',
    lg5T: 'Spar-Tresor gilt nur in der App', lg5: 'Die Sperre des Spar-Tresors gilt nur in dieser App. Sie ist keine Sperre auf der Blockchain. Gibst du deine Seed-Wörter in einer anderen Wallet ein oder installierst die App neu, sind die Coins sofort ausgebbar.',
    lg6T: 'Tauschen läuft über Drittanbieter', lg6: 'Kauf und Verkauf von BSV übernehmen Drittanbieter (ChangeNOW für den Kauf, wo angeboten Exolix für den Verkauf), nicht Kallubi. Es gelten deren Bedingungen, Kurse, Gebühren, Limits, Wartezeiten sowie Identitäts- und Geldwäsche-Prüfungen (AML). Sie können eine Transaktion zurückhalten oder ablehnen. Für ihren Dienst sind allein sie verantwortlich. Kallubi leitet nur deine Anfrage weiter und ist nicht Partei des Geschäfts.',
    lg7T: 'Kurse sind Schätzungen', lg7: 'Fiat-Werte (EUR/USD) sind nur eine Schätzung aus einer öffentlichen Preisquelle und können falsch oder verspätet sein.',
    lg8T: 'Beta-Software', lg8: 'Diese Version ist eine Beta. Beginne mit kleinen Beträgen und teste Wiederherstellen und Senden, bevor du ihr mehr anvertraust.',
    emptyHistT: 'Noch keine Transaktionen', emptyHistD: 'Sobald Geld ankommt oder du sendest, erscheint es hier.', emptyHistB: 'Jetzt empfangen',
    emptyBookT: 'Noch keine Kontakte', emptyBookD: 'Speichere Empfänger, damit du beim Senden nur noch tippen musst.', emptyBookB: 'Ersten Kontakt anlegen',
    emptyVaultT: 'Noch kein Spar-Tresor', emptyVaultD: 'Sperre einen Betrag bis zu einem Zeitpunkt, um ihn vor dir selbst zu schützen.', emptyVaultB: 'Tresor anlegen',
    emptySwapT: 'Noch keine Käufe', emptySwapD: 'Hier erscheinen deine Aufträge, sobald du einen angelegt hast.', emptySwapB: 'Betrag eingeben',
    udUnavailable: 'Adressbuch nicht verfügbar – bitte Wallet sperren und neu entsperren.', udQuarantined: 'Adressbuch und Verlauf dieser Wallet waren beschädigt. Die alte Datei wurde beiseitegelegt (nichts gelöscht), die Listen sind jetzt leer.',
    emptyRecentT: 'Noch keine Empfänger', emptyRecentD: 'Die letzten Empfänger erscheinen hier.'
  })
  Object.assign(I18N.en, {
    swap: 'Buy', more: 'More', lockShort: 'Lock', back: 'Back',
    grpFeatures: 'FEATURES', grpSettings: 'SETTINGS', grpInfo: 'INFO',
    mOffline: 'Offline sending', mOfflineD: 'Sign with an old phone (beta, testnet)',
    mContacts: 'Address book', mContactsD: 'Saved recipients',
    mVault: 'Savings vault', mVaultD: 'Lock BSV until a date',
    mSecurity: 'Security', mSecurityD: 'Password, auto-lock, unlock again before sending',
    mBackup: 'Backup', mBackupD: 'Seed words, save/import wallet file',
    mDisplay: 'Display', mDisplayD: 'Language, text size, privacy mode',
    mAdvanced: 'Advanced', mAdvancedOn: 'Advanced mode on', mAdvancedOff: 'Advanced mode off',
    mSupport: 'Help & support', mSupportD: 'Usually answered within 24 h',
    mLegal: 'Legal', mLegalD: 'Disclaimer, source code',
    mAbout: 'About Kallubi & updates', mAboutD: 'Version, checksum',
    secSecurity: 'Security', secDisplay: 'Display', secAdvanced: 'Advanced', secAbout: 'About Kallubi & updates',
    setPrivacy: 'Privacy mode', setPrivacyD: 'Hides balance and amounts (eye on the overview).',
    spTitle: 'Help & support', spSub: 'Questions, problems, ideas',
    spReply: 'Usually answered within 24 h (one-person project)', spX: 'Write on X',
    spNote: 'We never ask for your seed words or your password – not on X, not by email, not in a chat. Anyone who asks is a scammer.',
    spFaq1T: 'I lost my password', spFaq1: 'The password cannot be reset. With your seed words you can restore the wallet and choose a new password (“I already have a wallet”).',
    spFaq2T: 'My payment does not show up', spFaq2: 'Wait a few minutes and press Refresh. Check the transaction in the explorer before you send again.',
    spFaq3T: 'Where is my backup?', spFaq3: 'More → Backup: show your seed words (with password) and save the encrypted wallet file.',
    legalOpen: 'Legal', legalSub: 'Disclaimer, source code',
    legalIntro: 'Kallubi Wallet is open-source software. It is a beta release and is provided to you as it is. Real money is at stake, so please read these points once. It is not affiliated with the BSV Association. Nothing in this app is financial, legal or tax advice.',
    lg1T: 'As is, no warranty', lg1: 'The app is provided "as is", without any warranty. Bugs are possible. Use it entirely at your own risk. To the extent the law allows, the author is not liable for losses, including lost, stolen or unreachable coins.',
    lg2T: 'You hold the keys', lg2: 'Kallubi is non-custodial. Your seed words and keys stay on your computer. Kallubi never has access to your keys or your funds and cannot recover, reverse or freeze anything.',
    lg3T: 'Your seed is your responsibility', lg3: 'You alone are responsible for your seed words and your backup. If you lose them and your computer, the coins are gone for good. Never share them with anyone, and Kallubi will never ask for them.',
    lg4T: 'Transactions cannot be undone', lg4: 'Check the address and amount before every send. Network fees are paid to miners and are not refundable.',
    lg5T: 'Savings vault is app-only', lg5: 'The savings vault lock works only inside this app. It is not a lock on the blockchain. If you restore your seed words in another wallet or reinstall the app, the coins can be spent right away.',
    lg6T: 'Swaps are third-party services', lg6: 'Buying or selling BSV is done by third-party services (ChangeNOW for buying, and where offered, Exolix for selling), not by Kallubi. Their terms, rates, fees, limits, delays and identity or anti-money-laundering (AML) checks apply, and they may hold or refuse a transaction. They are solely responsible for their service. Kallubi only passes your request on and is not a party to the trade.',
    lg7T: 'Prices are estimates', lg7: 'Fiat values (EUR/USD) are only an estimate from a public price source and may be wrong or delayed.',
    lg8T: 'Beta software', lg8: 'This version is a beta. Start with small amounts and test restore and send before you trust it with more.',
    emptyHistT: 'No transactions yet', emptyHistD: 'As soon as money arrives or you send, it shows up here.', emptyHistB: 'Receive now',
    emptyBookT: 'No contacts yet', emptyBookD: 'Save recipients so sending only takes a tap.', emptyBookB: 'Add first contact',
    emptyVaultT: 'No savings vault yet', emptyVaultD: 'Lock an amount until a date to protect it from yourself.', emptyVaultB: 'Create vault',
    emptySwapT: 'No purchases yet', emptySwapD: 'Your orders appear here once you create one.', emptySwapB: 'Enter an amount',
    udUnavailable: 'Address book not available – please lock and unlock the wallet again.', udQuarantined: 'Address book and history of this wallet were damaged. The old file was set aside (nothing deleted); the lists are empty now.',
    emptyRecentT: 'No recipients yet', emptyRecentD: 'Your latest recipients appear here.'
  })

  if (!$('navApp')) return // ohne Seitenleiste (z. B. Prüfumgebung) nichts verdrahten

  /* ---------- Struktur ---------- */
  var TAB_OF = { overview: 'overview', send: 'overview', receive: 'overview', history: 'history', swap: 'swap', more: 'more', contacts: 'more', timelock: 'more', backup: 'more', settings: 'more', support: 'more', legal: 'more' }
  var BACK_OF = { send: 'overview', receive: 'overview', contacts: 'more', timelock: 'more', backup: 'more', settings: 'more', support: 'more', legal: 'more' }
  var PAGES = ['overview', 'receive', 'send', 'history', 'contacts', 'timelock', 'backup', 'settings', 'swap', 'more', 'support', 'legal']
  var SECTIONS = ['security', 'display', 'advanced', 'about']
  var current = 'overview'
  var section = ''

  function T (k) { return t(k) }
  function applySection () {
    var pg = $('pageSettings'); if (!pg) return
    pg.setAttribute('data-sec', section)
    pg.querySelectorAll('[data-sec]').forEach(function (c) {
      if (c === pg) return
      c.classList.toggle('secHidden', !!section && c.getAttribute('data-sec') !== section)
    })
    var title = section ? T('sec' + section[0].toUpperCase() + section.slice(1)) : T('settings')
    var h = $('tSettingsTitle'); if (h) { h.removeAttribute('data-i18n'); h.textContent = title }
    var s = $('tSettingsSub'); if (s) { s.removeAttribute('data-i18n'); s.textContent = section ? T('m' + section[0].toUpperCase() + section.slice(1) + 'D') : T('setSub') }
    var pr = $('r7Privacy'); if (pr) pr.checked = !!hideBalance
  }

  function openSection (id) {
    if (id === 'offline') { if (typeof window.__offlineOpen === 'function') window.__offlineOpen('app'); return }
    if (SECTIONS.indexOf(id) >= 0) { section = id; applySection(); showAppPage('settings'); return }
    if (id === 'contacts' || id === 'timelock' || id === 'backup' || id === 'support' || id === 'legal') { showAppPage(id); return }
  }
  window.__r7Open = openSection

  /* ---------- Mehr-Liste ---------- */
  function hubGroups () {
    var advOn = document.body.classList.contains('advanced')
    return [
      { k: 'grpFeatures', rows: [
        { id: 'contacts', ic: 'i-book', t: 'mContacts', d: 'mContactsD' },
        { id: 'timelock', ic: 'i-lock', t: 'mVault', d: 'mVaultD' }].concat(typeof window.__offlineAvailable === 'function' && window.__offlineAvailable() ? [{ id: 'offline', ic: 'i-qr', t: 'mOffline', d: 'mOfflineD' }] : []) },
      { k: 'grpSettings', rows: [
        { id: 'security', ic: 'i-shield', t: 'mSecurity', d: 'mSecurityD' },
        { id: 'backup', ic: 'i-file', t: 'mBackup', d: 'mBackupD' },
        { id: 'display', ic: 'i-palette', t: 'mDisplay', d: 'mDisplayD' },
        { id: 'advanced', ic: 'i-sliders', t: 'mAdvanced', d: advOn ? 'mAdvancedOn' : 'mAdvancedOff' }] },
      { k: 'grpInfo', rows: [
        { id: 'support', ic: 'i-help', t: 'mSupport', d: 'mSupportD' },
        { id: 'legal', ic: 'i-doc', t: 'mLegal', d: 'mLegalD' },
        { id: 'about', ic: 'i-info', t: 'mAbout', d: 'mAboutD' }] }
    ]
  }
  function renderHub () {
    var box = $('moreHub'); if (!box) return
    box.textContent = ''
    hubGroups().forEach(function (g) {
      var wrap = el('div', 'hubGroup')
      wrap.appendChild(el('div', 'hubLabel', T(g.k)))
      var list = el('div', 'hubBox')
      g.rows.forEach(function (r) {
        var b = el('button', 'hubRow'); b.type = 'button'; b.id = 'more-' + r.id
        b.setAttribute('aria-label', T(r.t) + ', ' + T(r.d))
        b.appendChild(icon(r.ic, 'ic hubIc'))
        var tx = el('span', 'hubTx'); tx.appendChild(el('b', '', T(r.t))); tx.appendChild(el('span', 'hubSub', T(r.d)))
        b.appendChild(tx); b.appendChild(icon('i-chev', 'ic hubChev'))
        b.onclick = function () { openSection(r.id) }
        list.appendChild(b)
      })
      wrap.appendChild(list); box.appendChild(wrap)
    })
  }

  /* ---------- Leerzustand: Karte mit nächstem Schritt (M3, wie Android) ---------- */
  var EMPTY = {
    hist: { ic: 'i-clock', t: 'emptyHistT', d: 'emptyHistD', b: 'emptyHistB', go: function () { showAppPage('receive') } },
    book: { ic: 'i-book', t: 'emptyBookT', d: 'emptyBookD', b: 'emptyBookB', go: function () { var i = $('ctName'); if (i) i.focus() } },
    vault: { ic: 'i-lock', t: 'emptyVaultT', d: 'emptyVaultD', b: 'emptyVaultB', go: function () { var i = $('tlAmount'); if (i) { i.focus(); i.select() } } },
    swap: { ic: 'i-swap', t: 'emptySwapT', d: 'emptySwapD', b: 'emptySwapB', go: function () { var i = $('swAmt'); if (i) i.focus() } }
  }
  window.__r7Empty = function (kind) {
    var d = EMPTY[kind]; var c = el('div', 'emptyCard'); c.setAttribute('data-empty', kind)
    if (!d) return c
    c.appendChild(icon(d.ic)); c.appendChild(el('b', '', T(d.t))); c.appendChild(el('div', 'muted', T(d.d)))
    var b = el('button', 'btn small primary emptyCta', T(d.b)); b.type = 'button'; b.onclick = d.go; c.appendChild(b)
    return c
  }
  var prevHistList = renderHistList
  renderHistList = function (list) { // eslint-disable-line no-global-assign
    prevHistList(list)
    var box = $('histBox')
    if (box && !(list && list.length)) { box.textContent = ''; box.appendChild(window.__r7Empty('hist')) }
  }

  /* ---------- Rechtliches ---------- */
  function renderLegal () {
    var c = $('legalCard'); if (!c) return
    c.textContent = ''
    c.appendChild(el('p', 'muted', T('legalIntro')))
    for (var i = 1; i <= 8; i++) {
      c.appendChild(el('div', 'lgT', T('lg' + i + 'T')))
      c.appendChild(el('p', 'muted lgB', T('lg' + i)))
    }
  }

  /* ---------- Kopfzeile + Leiste ---------- */
  function decorate (name) {
    current = name
    var tab = TAB_OF[name] || 'overview'
    document.querySelectorAll('#navApp button[data-tab]').forEach(function (b) {
      var on = b.getAttribute('data-tab') === tab
      b.classList.toggle('active', on)
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current')
    })
    var back = BACK_OF[name]
    var bb = $('hdrBack'), mk = $('hdrMark')
    if (bb) bb.classList.toggle('hidden', !back)
    if (mk) mk.classList.toggle('hidden', !!back)
    var nm = $('hdrName'); if (nm) nm.textContent = ($('chipName') && $('chipName').textContent) || '—'
    var net = $('hdrNet')
    if (net) {
      var test = (typeof session !== 'undefined' && session ? session.network : network) === 'test'
      net.textContent = test ? '● TESTNET' : '● MAINNET'
      net.classList.toggle('test', test)
    }
  }
  function goBack () {
    var to = BACK_OF[current]
    if (!to) return false
    showAppPage(to); return true
  }
  window.__r7Back = goBack
  window.__r7State = function () { return { current: current, section: section, tab: TAB_OF[current] } }

  var prevShow = showAppPage
  showAppPage = function (name) { // eslint-disable-line no-global-assign
    if (name === 'swap' && !FEATURE_BUY) name = 'overview'
    if (PAGES.indexOf(name) < 0) name = 'overview'
    if (name === 'more') { section = ''; applySection(); renderHub() }
    if (name === 'settings' && !section) applySection()
    prevShow(name)
    if (name === 'settings') applySection()
    if (name === 'legal') renderLegal()
    decorate(name)
  }
  // alle alten Bindungen der Leiste ersetzen (renderer.js, ui-r5, ui-r6 haben sie schon gesetzt – gleiche Funktion, hier zuletzt)
  document.querySelectorAll('#navApp button[data-view]').forEach(function (b) { b.onclick = function () { showAppPage(b.getAttribute('data-view')) } })
  var sw = $('navSwap'); if (sw) sw.classList.toggle('hidden', !FEATURE_BUY)
  var hb = $('hdrBack'); if (hb) hb.onclick = goBack

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || ev.defaultPrevented) return
    if (document.body.classList.contains('locked')) return
    if (document.querySelector('.modal-bg:not(.hidden)')) return
    var ae = document.activeElement // wer gerade tippt, verliert durch Esc keine Eingabe
    if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.type !== 'checkbox' && String(ae.value || '').length) return
    if (goBack()) ev.preventDefault()
  }, true) // Erfassungsphase: sieht den Dialog-Zustand, bevor ein anderer Esc-Handler ihn schließt

  /* ---------- Anzeige: Privat-Modus-Schalter, Textgröße hierher ---------- */
  var disp = document.querySelector('#pageSettings .card[data-sec="display"]')
  if (disp) {
    var row = el('div', 'setRow'); var st = el('div', 'st')
    var b1 = el('b'); b1.setAttribute('data-i18n', 'setPrivacy'); var sp = el('span'); sp.setAttribute('data-i18n', 'setPrivacyD')
    st.appendChild(b1); st.appendChild(sp); row.appendChild(st)
    var lab = el('label', 'switch'); var inp = el('input'); inp.type = 'checkbox'; inp.id = 'r7Privacy'; var sl = el('span', 'sl')
    lab.appendChild(inp); lab.appendChild(sl); row.appendChild(lab)
    disp.appendChild(row)
    inp.addEventListener('change', function () { if (!!hideBalance !== inp.checked) $('btnHideBal').click() })
    var zoomRow = document.querySelector('#pageSettings .setRow [data-i18n="zoomTitle"]')
    if (zoomRow) disp.insertBefore(zoomRow.closest('.setRow'), row)
  }

  /* ---------- Nutzerdaten: Fehler/Hinweise sichtbar machen ---------- */
  UD.setErrorHandler(function (e) { if (typeof window.__r5Toast === 'function') window.__r5Toast(errMsg(e), 6000) })
  UD.setNoticeHandler(function (k) { if (k === 'quarantined' && typeof window.__r5Toast === 'function') window.__r5Toast(T('udQuarantined'), 9000) })

  /* ---------- Hilfe: X-Link (Hauptprozess prüft die Adresse) ---------- */
  var xb = $('btnSupportX'); if (xb) xb.onclick = function () { api.openExternal('https://x.com/KallubiBSV').catch(function () {}) }
  api.about().then(function (a) {
    var l = $('legalRepoLink'); if (!l) return
    l.textContent = String(a.repo || '').replace(/^https:\/\//, '')
    l.onclick = function (ev) { ev.preventDefault(); api.openExternal(a.repo).catch(function () {}) }
  }).catch(function () {})

  /* ---------- Sprache: alles neu beschriften ---------- */
  var prevApply = applyI18n
  applyI18n = function () { // eslint-disable-line no-global-assign
    prevApply()
    renderHub(); renderLegal(); applySection(); decorate(current)
    document.querySelectorAll('#hdrBack').forEach(function (b) { b.setAttribute('aria-label', T('back')) })
  }
  var advToggle = $('advToggle')
  if (advToggle) advToggle.addEventListener('change', function () { renderHub() })
  var advLock = $('advToggleLock'); if (advLock) advLock.addEventListener('change', function () { renderHub() })
  applyI18n()
})()
