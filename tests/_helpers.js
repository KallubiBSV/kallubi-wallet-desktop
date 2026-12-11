'use strict'
/**
 * Gemeinsame Test-Hilfen: eigenes, leeres HOME (echte Wallet-Dateien werden NIE berührt)
 * und ein Netzwerk-Wächter – Tests dürfen nichts ins Internet senden.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kallubi-test-home-'))
process.env.HOME = home
process.env.USERPROFILE = home
globalThis.fetch = async function (url) { throw new Error('TEST: Netzwerkzugriff verboten: ' + url) }
const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
module.exports = { home, ABANDON }
