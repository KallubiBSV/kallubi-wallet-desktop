#!/bin/bash
# Kallubi BSV Wallet – .deb nach dem Entfernen: Verknüpfung und AppArmor-Profil aufräumen.
# Wallet-Dateien im Home-Ordner der Nutzer werden NIE angefasst.
if type update-alternatives >/dev/null 2>&1; then update-alternatives --remove kallubi-bsv-wallet '/opt/Kallubi BSV Wallet/kallubi-bsv-wallet' || true; fi
[ -L /usr/bin/kallubi-bsv-wallet ] && [ ! -e /usr/bin/kallubi-bsv-wallet ] && rm -f /usr/bin/kallubi-bsv-wallet
if [ "$1" = "remove" ] || [ "$1" = "purge" ]; then
  if [ -f /etc/apparmor.d/kallubi-bsv-wallet ]; then
    apparmor_parser -R /etc/apparmor.d/kallubi-bsv-wallet 2>/dev/null || true
    rm -f /etc/apparmor.d/kallubi-bsv-wallet
  fi
fi
exit 0
