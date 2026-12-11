#!/bin/bash
# Kallubi BSV Wallet – .deb nach der Installation (28.11.2026).
# Ziel: Chromium-Sandbox bleibt AN (kein --no-sandbox), auch unter Ubuntu 24.04+/26.04
# (dort sperrt AppArmor unprivilegierte User-Namespaces).
#  1. chrome-sandbox gehört root und hat setuid 4755 → Rückfall-Sandbox funktioniert immer.
#  2. Ist AppArmor 4 aktiv (Ubuntu 24.04+), bekommt NUR dieses Programm die Erlaubnis für
#     User-Namespaces (eigenes Profil, gleiches Muster wie Ubuntu es für Chrome/Electron-Apps nutzt).
set -e
APP_DIR='/opt/Kallubi BSV Wallet'
BIN="$APP_DIR/kallubi-bsv-wallet"

if type update-alternatives >/dev/null 2>&1; then
  if [ -L /usr/bin/kallubi-bsv-wallet ] && [ "$(readlink /usr/bin/kallubi-bsv-wallet)" != /etc/alternatives/kallubi-bsv-wallet ]; then rm -f /usr/bin/kallubi-bsv-wallet; fi
  update-alternatives --install /usr/bin/kallubi-bsv-wallet kallubi-bsv-wallet "$BIN" 100 || ln -sf "$BIN" /usr/bin/kallubi-bsv-wallet
else
  ln -sf "$BIN" /usr/bin/kallubi-bsv-wallet
fi

chown root:root "$APP_DIR/chrome-sandbox" || true
chmod 4755 "$APP_DIR/chrome-sandbox" || true

if [ -d /etc/apparmor.d ] && [ -e /sys/kernel/security/apparmor ] && apparmor_parser --version 2>/dev/null | grep -qE 'version [4-9]'; then
  cat > /etc/apparmor.d/kallubi-bsv-wallet <<'PROFILE'
# Kallubi BSV Wallet: erlaubt User-Namespaces nur für dieses Programm (Chromium-Sandbox).
abi <abi/4.0>,
include <tunables/global>

profile kallubi-bsv-wallet "/opt/Kallubi BSV Wallet/kallubi-bsv-wallet" flags=(unconfined) {
  userns,
  include if exists <local/kallubi-bsv-wallet>
}
PROFILE
  apparmor_parser -r -T -W /etc/apparmor.d/kallubi-bsv-wallet || true
fi

if hash update-desktop-database 2>/dev/null; then update-desktop-database /usr/share/applications || true; fi
exit 0
