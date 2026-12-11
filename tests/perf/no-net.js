'use strict'
// Nur für die Prüfung: jeder echte Netzzugriff aus Unit-Tests wird sichtbar (Tests setzen bei Bedarf eine eigene Attrappe).
globalThis.fetch = async function (u) { throw new Error('NO-NET-GUARD: ' + String(u && u.url || u)) }
