# @blockvault-ai/wdk-wallet-btc-pqvault

WDK module to create and manage post-quantum vaults for the bitcoin blockchain.

Each account is a vault: a P2WSH address locked with PQSB-segwit (tags over groups) that can be spent **once**, by a
spend that stays safe against a quantum attacker who sees it in the mempool, up to the vault's level. The signature
search runs in [`@blockvault-ai/pqsb`](https://github.com/blockvault-ai/pqsb) (WebGPU, or WASM on the CPU). The
construction follows the Espresso Systems paper; see the pqsb
[spec](https://github.com/blockvault-ai/pqsb/tree/main/spec).

> Experimental and not audited. Read the pqsb
> [safety rules](https://github.com/blockvault-ai/pqsb/blob/main/spec/09-safety.md) before holding real funds.

## Installation

```bash
npm install @blockvault-ai/wdk-wallet-btc-pqvault @blockvault-ai/pqsb
```

## Usage

```javascript
import WDK from '@tetherto/wdk'
import WalletManagerBtcPqvault from '@blockvault-ai/wdk-wallet-btc-pqvault'
import { createNodeClient } from '@blockvault-ai/pqsb/node'

const pqsbClient = createNodeClient()

const wdk = new WDK(seedPhrase).registerWallet('bitcoin-pqvault', WalletManagerBtcPqvault, {
  network: 'bitcoin',
  level: 80,
  client: { type: 'electrum', clientConfig: { host: 'electrum.blockstream.info', port: 50_002, protocol: 'tls' } },
  pqsbClient,
  spendStore
})

const vault = await wdk.getAccount('bitcoin-pqvault', 0)

// Fund the vault once, then wait for 3 confirmations.
const address = await vault.getAddress()
const { state } = await vault.getVaultStatus()

// Pay the whole deposit: a vault never pays change.
const { amount } = await vault.getMaxSpendable()
const { hash, fee } = await vault.sendTransaction({ to: 'bc1q...', value: amount })

wdk.dispose()
pqsbClient.dispose()
```

`spendStore` keeps the vault's one signed spend. It must be durable, shared by every device that holds the seed, and
keep the first spend of an address only:

```javascript
const spendStore = {
  async get (address) { /* return the stored spend of the address, or null */ },
  async put (spend) { /* insert if absent; resolve only once it is durable */ }
}
```

In browsers, create the pqsb client with a module worker:

```javascript
import { createPqsbClient } from '@blockvault-ai/pqsb'

const pqsbClient = createPqsbClient(() => new Worker(new URL('./pqsb.worker.js', import.meta.url), { type: 'module' }))
// pqsb.worker.js: import '@blockvault-ai/pqsb/worker'
```

Bundlers must not pre-bundle `@blockvault-ai/pqsb` (Vite: `optimizeDeps.exclude`), so its WASM file is emitted.

Under Bare, the module loads from its `bare` entry. Create the pqsb client in the same thread, with the WDK runtime's
import map:

```javascript
import { createPqsbClient } from '@blockvault-ai/pqsb' with { imports: 'bare-wdk-runtime/imports' }
import { inlinePort } from '@blockvault-ai/pqsb/inline' with { imports: 'bare-wdk-runtime/imports' }
import { loadPqsbModule } from '@blockvault-ai/pqsb/node' with { imports: 'bare-wdk-runtime/imports' }

const pqsbClient = createPqsbClient(() => inlinePort({ loadModule: loadPqsbModule }), { cpuWorkers: 1 })
```

## Configuration

| Option | Type | Default | Description |
|---|---|---|---|
| `pqsbClient` | `PqsbClient` | required | Creates vaults and searches for their signatures. The caller owns it and disposes it. |
| `spendStore` | `BtcPqvaultSpendStore` | none | Where signed spends are kept. Required to sign. |
| `level` | `80 \| 88` (`64 \| 72` on test networks) | `80` | The vault's security level, in bits. |
| `network` | `'bitcoin' \| 'testnet' \| 'regtest'` | `'bitcoin'` | The network. |
| `client` | `IBtcClient`, descriptor, or a list of them | Electrum `electrum.blockstream.info:50001` | As in `@tetherto/wdk-wallet-btc`: `electrum` (`tcp`, `tls`, `ssl`), `electrum-ws` and `blockbook-http` descriptors. A list enables failover. |
| `retries` | `number` | one per extra client | Retries of the failover. |
| `transactionMaxFee` | `number \| bigint` | none | Maximum fee of `signTransaction` and `sendTransaction`, in satoshis. |

In browsers use an `electrum-ws` or `blockbook-http` client, or pass your own `IBtcClient` object.

## Supported chains and operations

Bitcoin mainnet, testnet and regtest.

| Operation | Support |
|---|---|
| `getAccount(index)`, `getAccountByPath("<index>'")` | Vault at `m/9393'/coin'/index'` (coin 0 on bitcoin, 1 on test networks). |
| `getAddress`, `getBalance`, `getVaultStatus` | Balance is the deposit the vault spends, while confirmed and unspent. |
| `quoteSendTransaction`, `getMaxSpendable({ feeRate })` | Fee of the vault spend. |
| `signTransaction(tx, { onProgress })` | Returns the signed hex, kept by the spend store first. |
| `sendTransaction(tx \| hex, timeoutMs)` | Signs (or takes the stored spend) and broadcasts. |
| `cancel()` | Stops a running signature search. |
| `getTransfers({ direction, limit, skip })` | As in `@tetherto/wdk-wallet-btc`: the deposits (incoming) and the payment of the spend (outgoing). |
| `getTransaction`, `waitForTransaction`, `getTransactionReceipt` | As in `@tetherto/wdk-wallet-btc`, for the vault's history. |
| `getFeeRates` | mempool.space: `normal` is the hour rate, `fast` the next-block rate. |
| `sign`, `verify`, `transfer`, `quoteTransfer`, `getTokenBalance` | `UnsupportedOperationError`. |

`keyPair` is always `null`: the vault key has no public key.

## Errors

| Error | When | What to do |
|---|---|---|
| `VaultAlreadySignedError` (`TransactionError`, reason `VAULT_ALREADY_SIGNED`) | The vault already signed another payment. | Broadcast the stored spend (`sendTransaction(spend.hex)`); never try to sign again. |
| `VaultSpentError` (reason `VAULT_SPENT`) | The chain shows a spend this module did not sign. | Stop: another device or party spent the vault. |
| `TransactionError` reason `UNCONFIRMED_DEPOSIT` | The deposit has fewer than 3 confirmations (1 on test networks). | Wait and retry. |
| `TransactionError` reason `DEPOSIT_MISSING` | The deposit of the stored spend left the chain (reorg). | Do not broadcast; check the chain. |
| `TransactionError` reason `SPEND_NOT_STORED` | The spend store did not keep the spend. | Fix the store; nothing was broadcast. |
| `TransactionError` reason `SIGNING_CANCELLED` / `SIGNING_FAILED` | `cancel()` was called, or the search failed. | Retry signing. |
| `TransactionError` reason `INSUFFICIENT_BALANCE` | No deposit, or it doesn't cover amount and fee. | Fund the vault, or send `getMaxSpendable().amount`. |
| `ValueError` | Invalid address, amount, path, fee rate or configuration; dust; an unspendable remainder; no spend store. | Fix the input. |
| `MaximumFeeExceededError` | The fee exceeds `transactionMaxFee`. | Raise the cap or lower the fee rate. |
| `DisposalError` | The account or manager was disposed. | Create a new manager. |

The module exports the errors it throws, including the `@tetherto/wdk-wallet` ones.

## Fees

The fee rate is the given `feeRate` (sat/vB), or the client's estimate for `confirmationTarget` (default: 1 block).
It must be 1 to 2,000 sat/vB. A vault spend can't be replaced (a second signature would expose the vault), so send it
at the next-block rate. A remainder up to the dust limit goes to the fee; a larger one is refused. `transactionMaxFee`
caps `signTransaction` and `sendTransaction` and throws `MaximumFeeExceededError`.

## Known limitations

- A vault spends one deposit only: the first confirmed one (the largest in its block). Later deposits stay locked;
  `getVaultStatus().extraDeposits` lists them.
- The chain client is trusted for deposits and confirmations. A lying client can make the vault sign a spend of a
  deposit that isn't on the chain; broadcasting it reveals the openings. Use your own node or several clients.
- Under Bare the signature search runs on the CPU, in the thread of the pqsb client (no WebGPU, no worker threads).
- Live mainnet tests are not automated; CI runs unit tests, the Bare runtime test, and a regtest run through WDK Core
  with Bitcoin Core.

## Supported WDK versions

`@tetherto/wdk-wallet` `^1.0.0-beta.26`, `@tetherto/wdk-wallet-btc` `^1.0.0-beta.19`, `@tetherto/wdk` `^1.0.0-beta.24`.

## Development

```bash
npm install
npm test
npm run lint
npm run test:bare
BITCOIN_BIN=/path/to/bitcoin/bin npm run test:integration
```

The type declarations in `types/` are maintained by hand. Update them whenever the public API in `src/` changes, and
check them with the `wdk-review-dts` skill from [wdk-agent-skills](https://github.com/tetherto/wdk-agent-skills).

## Support

Open an [issue](https://github.com/blockvault-ai/wdk-wallet-btc-pqvault/issues). Report vulnerabilities as described in
[SECURITY.md](SECURITY.md).

## License

Apache-2.0
