'use strict'
/**
 * r6 (Festung): Electron-„Fuses“ nach dem Packen umlegen (electron-builder afterPack).
 * Schaltet gefährliche Hintertüren der fertigen Datei ab:
 *  - RunAsNode aus: die App-Datei lässt sich nicht als beliebiger Node-Interpreter missbrauchen (ELECTRON_RUN_AS_NODE).
 *  - NODE_OPTIONS und --inspect aus: kein Debugger/Einschleusen über Umgebung oder Kommandozeile.
 *  - OnlyLoadAppFromAsar an: es wird nur app.asar geladen, kein „app“-Ordner daneben.
 *  - Cookie-Verschlüsselung an.
 * Bewusst NICHT umgelegt: GrantFileProtocolExtraPrivileges (die App lädt ihre Seite per file://) und
 * EnableEmbeddedAsarIntegrityValidation (wirkt nur mit eingebettetem Hash + signierter Datei; auf Windows/macOS hier nicht
 * prüfbar – ein falsch gesetztes Fuse würde die App am Start hindern. Erst nach Test auf diesen Systemen einschalten).
 */
const path = require('path')
const { spawnSync } = require('child_process')
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses')

// 28.11.2026: macOS-Builds auf Linux – Apples `codesign` gibt es hier nicht. Nach dem Umlegen der Fuses wird die
// .app mit `rcodesign` (apple-codesign, Open Source) ad hoc neu signiert (wie `codesign --sign -`), sonst startet sie
// auf Apple Silicon nicht. Keine Apple-ID, kein Zertifikat: Gatekeeper verlangt weiterhin Rechtsklick → Öffnen.
function adHocSignOnLinux (app) {
  const bin = process.env.RCODESIGN || 'rcodesign'
  const r = spawnSync(bin, ['sign', app], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('rcodesign (ad hoc) fehlgeschlagen: ' + String(r.stderr || r.error || '').slice(0, 300))
}

exports.default = async function (context) {
  const p = context.packager
  const name = p.appInfo.productFilename
  let exe
  if (context.electronPlatformName === 'darwin') exe = path.join(context.appOutDir, name + '.app')
  else if (context.electronPlatformName === 'win32') exe = path.join(context.appOutDir, name + '.exe')
  else exe = path.join(context.appOutDir, p.executableName)
  await flipFuses(exe, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: context.electronPlatformName === 'darwin' && process.platform === 'darwin',
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true
  })
  if (context.electronPlatformName === 'darwin' && process.platform !== 'darwin') adHocSignOnLinux(exe)
  console.log('  • Electron-Fuses gesetzt: ' + path.basename(exe))
}
