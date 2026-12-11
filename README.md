# Kallubi Wallet (Desktop)

**v1.0.4** — Downloads and SHA-256 checksums: [kallubi-bsv-explorer.de](https://kallubi-bsv-explorer.de)

Non-custodial **desktop** wallet for Bitcoin SV (BSV), built with Electron. Windows, Linux and macOS.

Project under the Kallubi name. Not affiliated with the BSV Association. Unofficial client.

## Disclaimer (liability notice)

This software is provided **"AS IS", without warranty of any kind**, express or implied (see sections 7 and 8 of the [Apache License 2.0](LICENSE)). It is not financial, legal or investment advice. The authors are not liable for any loss or damage arising from its use, including loss of funds. You are responsible for your seed, password and backups. Start with a small amount.

The app shows the same liability notice in German and English at first start (it must be accepted) and keeps it under **More → Legal**.

## What it does

- BIP39 12-word seed, optional extra word (passphrase, 13th word)
- Kallubi derivation or BIP44 (including Electrum / Centi-style scan)
- Mainnet and testnet
- Send, receive, QR codes, history, address book
- Multiple wallets, encrypted locally on the device
- Buying BSV through a third-party exchange (the exchange partner is reached through a Kallubi proxy; the wallet only sends your receiving address and the order details, never keys). Selling is not part of 1.0.4.
- App-level hold (“savings vault”) — **not** an on-chain lock
- Offline signing support (import/export of unsigned and signed transactions); the separate offline signer is not part of this repository
- German / English UI

Keys never leave the device. Balance, coins and history are looked up over HTTPS from public blockchain data services; broadcast uses Kallubi's own node when it is fully synced, otherwise a public broadcast service. The list of allowed servers is in [`security/allowed-domains.txt`](security/allowed-domains.txt).

## Where to look first

1. Seed and key storage: `wallet-store.cjs`, `wallet-core.cjs`, `wallet-derive.cjs`, `wallet-hd.cjs`, `wallet-passphrase.cjs`
2. Building and signing transactions, fees, dust, change: `wallet-core.cjs`, `wallet-fee.cjs`, `wallet-change.cjs`, `wallet-txhex.cjs`, `wallet-offline.cjs`
3. Sending and broadcasting: `wallet-chain.cjs`, `wallet-node.cjs`, `wallet-ipc.cjs`, `main.js`
4. Guards (clipboard, navigation, outgoing links, rate limits): `wallet-guard.cjs`, `wallet-ratelimit.cjs`, `preload.js`
5. Buying flow: `wallet-swap.cjs`, `wallet-swapmem.cjs`, `swap-coins.js`

## Security model

- Keys are derived and stored only on your machine (`~/.kallubi-bsv-wallet` on Linux; the folder name is kept so existing installs still find their wallets).
- Wallet files use AES-256-GCM and scrypt. The password is required again before every send and backup export.
- The window is sandboxed (Electron `contextIsolation`, no `nodeIntegration`, strict CSP, no remote content).
- Seed, WIF and raw keys cannot be copied to the clipboard. Copied addresses are cleared after 60 seconds.
- There has been no paid security review. Read the code and build it yourself if you need that bar. See [SECURITY.md](SECURITY.md).

## Build from source

Needs Node.js 20+ and npm.

```bash
git clone https://github.com/KallubiBSV/kallubi-wallet-desktop.git
cd kallubi-wallet-desktop
npm ci
npm start
```

Linux: keep the Chromium sandbox on and never start with `--no-sandbox`. For development from source: `sudo chown root:root node_modules/electron/dist/chrome-sandbox && sudo chmod 4755 node_modules/electron/dist/chrome-sandbox`, then `npm start`. See `LINUX-SANDBOX.txt` for the packaged builds.

```bash
npm run pack:linux       # AppImage + .deb
npm run pack:win         # installer + portable EXE
npm run pack:mac         # zip, Apple Silicon + Intel
```

## Running tests

The tests run offline with throwaway keys and the public BIP39 test vector (`abandon … about`). They never touch real funds.

```bash
npm ci
npm test                 # unit tests (node --test)
npm run security-check   # domain allow-list, packaging and source checks
```

`npm run e2e` starts a real Electron window under Xvfb (offline, nothing is sent).

## Report a vulnerability

Please report security problems **privately**. See [SECURITY.md](SECURITY.md). Never send a real seed, key or funded wallet.

## License

Apache License 2.0 — see `LICENSE` and `NOTICE`.

The name “Kallubi” and the logos are not licensed under Apache-2.0. The `@bsv/sdk` package used at runtime is under the Open BSV License (not Apache-2.0); see `NOTICE`.
