'use strict'
/**
 * Chromium/Electron: Hintergrund-Netz (Komponenten-Update, Safe Browsing, Rechtschreib-Wörterbücher,
 * Field Trials, Domain Reliability, QUIC-Pings, Autofill-Server, Certificate Transparency, …)
 * abschalten, bevor die App bereit ist. Shared by main.js (Produktion) – derselbe Schaltersatz
 * gilt damit auch für die E2E, die main.js lädt.
 *
 * Schalter MÜSSEN vor app.whenReady gesetzt werden (app.commandLine.appendSwitch).
 * webRequest-Allowlist und Rechtschreibprüfung greifen auf der Session. Die leere
 * Wörterbuch-URL darf NICHT verwendet werden: Electron fällt dann auf den Standard
 * (redirector.gvt1.com/edgedl/chrome/dict/) zurück. Stattdessen eine lokale file:-URL.
 *
 * Zusätzlich app.on('session-created') — sonst startet defaultSession den Hunspell-Download
 * schon vor dem hardenSession-Aufruf in whenReady (gemessen: en-us-10-2.bdic).
 */
const FEATURES = [
  'AutofillServerCommunication',
  'CertificateTransparencyComponentUpdater',
  'Translate',
  'MediaRouter',
  'DialMediaRouteProvider',
  'OptimizationHints',
  'InterestFeedContentSuggestions',
  'InterestFeedV2',
  'NetworkTimeServiceQuerying',
  'CalculateNativeWinOcclusion',
  'Tls13EarlyData',
  'SpellingService'
].join(',')

/** Niemals http(s): Electron würde sonst das Hunspell-Wörterbuch von Google laden. */
const SPELLCHECK_DICT_URL = 'file:///kallubi-disabled-spellcheck/'

/** Jeder Eintrag: [schalter] oder [schalter, wert]. Reihenfolge ist die Anwendungreihenfolge. */
const SWITCHES = [
  ['disable-background-networking'],
  ['disable-component-update'],
  ['disable-domain-reliability'],
  ['disable-sync'],
  ['disable-client-side-phishing-detection'],
  ['no-pings'],
  ['no-first-run'],
  ['no-default-browser-check'],
  ['metrics-recording-only'],
  ['safebrowsing-disable-auto-update'],
  ['disable-field-trial-config'],
  ['disable-quic'],
  ['disable-crash-reporter'],
  ['disable-breakpad'],
  ['dns-over-https-mode', 'off'],
  ['disable-features', FEATURES]
]

function applyCommandLine (app) {
  if (!app || !app.commandLine || typeof app.commandLine.appendSwitch !== 'function') {
    throw new TypeError('applyCommandLine: app.commandLine fehlt')
  }
  SWITCHES.forEach(function (s) {
    if (s.length === 1) app.commandLine.appendSwitch(s[0])
    else app.commandLine.appendSwitch(s[0], s[1])
  })
}

/**
 * Jede neu erzeugte Session sofort härten — vor whenReady registrieren.
 */
function hookSessions (app, isAllowedRequest) {
  if (!app || typeof app.on !== 'function') {
    throw new TypeError('hookSessions: app.on fehlt')
  }
  app.on('session-created', function (ses) {
    hardenSession(ses, isAllowedRequest)
  })
}

/**
 * Session härten: keine Rechtschreib-Wörterbuch-Downloads, und (falls übergeben)
 * dieselbe URL-Allowlist wie für das Fenster (nur file:/data:/blob: der App).
 */
function hardenSession (ses, isAllowedRequest) {
  if (!ses) return
  try {
    if (typeof ses.setSpellCheckerEnabled === 'function') ses.setSpellCheckerEnabled(false)
  } catch (e) { /* ältere Electron-Builds */ }
  try {
    if (typeof ses.setSpellCheckerDictionaryDownloadURL === 'function') {
      ses.setSpellCheckerDictionaryDownloadURL(SPELLCHECK_DICT_URL)
    }
  } catch (e) { /* egal */ }
  if (typeof isAllowedRequest === 'function' && ses.webRequest && typeof ses.webRequest.onBeforeRequest === 'function') {
    ses.webRequest.onBeforeRequest(function (details, cb) {
      cb({ cancel: !isAllowedRequest(details.url) })
    })
  }
}

module.exports = { FEATURES, SWITCHES, SPELLCHECK_DICT_URL, applyCommandLine, hookSessions, hardenSession }
