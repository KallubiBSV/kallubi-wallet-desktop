/* Kallubi BSV Wallet – Hilfsanzeige „N Adressen mit Guthaben“ unter der Empfangsadresse.
   r5 (#48): früher lief hier alle 800 ms ein Timer, der Knöpfe neu baute und Listener anhängte.
   Der alte „Scan HD“-Knopf ist durch den HD-Scan im Wiederherstellen-Formular ersetzt (ui-r5-restore.js).
   Jetzt: einmalig beim Start, kein Timer, kein Netzwerk. */
;(function () {
  'use strict'
  function start () {
    if (document.getElementById('hdListBox')) return
    var ap = document.getElementById('addrPath')
    if (!ap || !ap.parentNode) return
    var box = document.createElement('div')
    box.id = 'hdListBox'
    box.className = 'muted hdListBox'
    ap.parentNode.appendChild(box)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()
})()
