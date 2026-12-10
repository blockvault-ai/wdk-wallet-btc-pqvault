# Changelog

All notable changes to `@blockvault-ai/wdk-wallet-btc-pqvault` are recorded in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

Record every release. For each breaking change, add the steps callers need to migrate.

## [1.0.0-beta.2]

### Added

- `getTransfers({ direction, limit, skip })` on `WalletAccountBtcPqvault`, as in `@tetherto/wdk-wallet-btc`.
- The Bare runtime test (`npm run test:bare`), run in CI: exports, vault derivation and a full sign-and-send flow
  from the `bare` entry.

### Changed

- `@blockvault-ai/pqsb` 0.1.1, which runs under Bare (no `performance` global needed).

## [1.0.0-beta.1]

### Added

- `WalletManagerBtcPqvault`, `WalletAccountBtcPqvault` and `WalletAccountReadOnlyBtcPqvault`, built from the
  `create-wdk-module` scaffold: one post-quantum vault (PQSB-segwit) per account, key at `m/9393'/coin'/index'`.
- Bitcoin clients as in `@tetherto/wdk-wallet-btc`: `IBtcClient` objects or `electrum`, `electrum-ws` and
  `blockbook-http` descriptors, with failover and `retries`.
- Vault additions: `config.level`, `config.pqsbClient`, `config.spendStore`, `getVaultStatus()`, `cancel()` and
  `signTransaction(tx, { onProgress })`.

### Migrating from 0.x

The 0.x releases were not built from the scaffold and are deprecated.

- Rename `WalletManagerBtcPqVault`, `WalletAccountBtcPqVault`, `WalletAccountReadOnlyBtcPqVault` to `...BtcPqvault`.
- Replace the `esplora` client with an `IBtcClient` object or an `electrum-ws` / `blockbook-http` descriptor.
- Pass `config.pqsbClient` (required); `spawnWorker`, `cpuWorkers`, `changeAddress`, `minConfirmations` and
  `allowUnconfirmedFunding` are removed (confirmations are 3 on bitcoin and 1 on test networks).
- `signTransaction` returns the signed hex; read the full record with `getVaultStatus().signed` or the spend store.
- `sendTransaction(tx, timeoutMs)` takes a transaction or the stored spend's hex.
- `getMaxSpendable({ feeRate })` no longer takes `to` or `confirmationTarget`.
- `getAccountByPath` takes `"<index>'"`; `warmUp`, `serializeSpend`, `parseSpend`, `expectedTries`,
  `createEsploraClient` and `createMemorySpendStore` are removed.
