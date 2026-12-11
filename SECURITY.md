# Security

## What this wallet does

- Non-custodial desktop wallet for Bitcoin SV (BSV).
- Keys are derived on the device (BIP39 seed, optional extra word (passphrase, 13th/25th word)).
- The encrypted wallet file stays on the local machine (`~/.kallubi-bsv-wallet` on Linux).
- Balance, UTXOs and history come from public blockchain data services over HTTPS; a transaction is sent through Kallubi's own node when it is synced, otherwise through a public broadcast service. There is no Kallubi key server.

## Hardening in 1.0.4

- Electron: `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP (`default-src 'none'`, no network from the window), navigation / new windows blocked, permissions denied, every IPC input validated in the main process, fuses flipped after packing (`scripts/fuses.cjs`).
- Passwords: needed again before every send, swap deposit and backup export; wrong-password lockout (4 free tries, then 30 s doubling up to 1 h, one counter per wallet for every password path, persisted on disk so a restart does not reset it). A local attacker who can delete the counter file can also copy the wallet file and guess offline – that resistance rests on scrypt (N=2^15) and the 12-character minimum for new passwords.
- Seed / WIF / 64-hex keys are refused by the clipboard and QR functions; copied addresses/txids are cleared after 60 s and on lock/quit.
- Wallet files: AES-256-GCM, scrypt, atomic write + read-back check. Key and plaintext buffers are zeroed right after use (real `Buffer`s). Key objects are neutralised on lock (the SDK keeps the key as an immutable BigInt – the old value stays in the heap until garbage collection; JavaScript cannot wipe it).
- Packaged app refuses to start with debugger / remote-control switches (`--remote-debugging-*`, `--inspect*`); links to other sites are limited to exact transaction pages and a few fixed hosts; an imported seed/key is cleared from the clipboard after the import.
- Honest limits: screen-capture protection (`setContentProtection`) does nothing on Linux; JavaScript strings cannot be wiped from memory (best effort); the checksum shown in “About” is computed by the app itself – compare it with the checksum published on the project site before trusting a download; this release uses `@bsv/sdk` 2.4.1, so the earlier advisory GHSA-vjpq-xx5g-qvmm (BRC-104 auth module) does not apply; remaining dependency-scan findings are build-time (electron-builder) only; the packaged app trusts only the certificate list built into it (Mozilla list) for its own network requests, not the operating system’s store, so a corporate TLS proxy that requires a user-installed CA will not be trusted (intentional); the packaged app ignores `NODE_EXTRA_CA_CERTS` (Electron fuse) and refuses to start if `NODE_TLS_REJECT_UNAUTHORIZED` is not 1 or `NODE_USE_SYSTEM_CA` is set.

## What this wallet does not do

- It does not send your seed, WIF, or password to any server.
- It is **not** an official BSV Association product.
- There has been no paid security review. Read the code and build it yourself if you need that bar.

## How to review

1. Clone this repository.
2. Read `package.json` (dependencies only).
3. Search the source for `fetch(`, `http`, `eval(`, `child_process`, `WebSocket`.
4. Build with the README commands. Prefer that binary over a prebuilt AppImage/ZIP if you do not trust the build machine.

## Reporting a problem

Email **Kallubi@proton.me**. Do not open an issue that contains a seed, WIF, or screenshot of a funded wallet.
