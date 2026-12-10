// Copyright 2026 BlockVault <dev@blockvault.ai>
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

'use strict'

import {
  NoSuchElementError,
  ProviderError,
  ProviderErrorReason,
  TransactionError,
  TransactionErrorReason,
  UnsupportedOperationError,
  ValueError,
  WalletAccountReadOnly
} from '@tetherto/wdk-wallet'

import { address as btcAddress, Transaction } from 'bitcoinjs-lib'

import { VaultAlreadySignedError, VaultErrorReason, VaultSpentError } from './errors.js'

import { createClients, resolveVaultSettings } from './internal/vault-config.js'

/** @typedef {import('bitcoinjs-lib').Network} Network */

/** @typedef {import('@blockvault-ai/pqsb').PqsbClient} PqsbClient */
/** @typedef {import('@blockvault-ai/pqsb').PqsbOutput} PqsbOutput */
/** @typedef {import('@blockvault-ai/pqsb').PqsbBackend} PqsbBackend */

/** @typedef {import('@tetherto/wdk-wallet').TransactionResult} TransactionResult */
/** @typedef {import('@tetherto/wdk-wallet').TransferOptions} TransferOptions */
/** @typedef {import('@tetherto/wdk-wallet').TransferResult} TransferResult */
/** @typedef {import('@tetherto/wdk-wallet').TransactionReceipt} TransactionReceipt */

/** @typedef {import('@tetherto/wdk-wallet-btc').BtcWalletConfig} BtcWalletConfig */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcTransaction} BtcTransaction */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcTransactionDetails} BtcTransactionDetails */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcTransactionReceipt} BtcTransactionReceipt */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcMaxSpendableResult} BtcMaxSpendableResult */
/** @typedef {import('@tetherto/wdk-wallet-btc').IBtcClient} IBtcClient */

/**
 * A bitcoin client, or the descriptor of one (see the wdk-wallet-btc module).
 *
 * @typedef {Exclude<NonNullable<BtcWalletConfig['client']>, unknown[]>} BtcClientOption
 */

/**
 * The security level of a vault, in bits. 64 and 72 are for test networks only.
 *
 * @typedef {64 | 72 | 80 | 88} BtcPqvaultLevel
 */

/**
 * The name of a bitcoin network.
 *
 * @typedef {"bitcoin" | "regtest" | "testnet"} BtcPqvaultNetwork
 */

/**
 * The one signed spend of a vault, as kept by the spend store.
 *
 * @typedef {Object} BtcPqvaultSpend
 * @property {string} address - The vault's address.
 * @property {string} path - The vault key's derivation path.
 * @property {BtcPqvaultLevel} level - The vault's security level.
 * @property {BtcPqvaultNetwork} network - The vault's network.
 * @property {string} txid - The spend's transaction id.
 * @property {string} hex - The signed raw transaction, hex-encoded.
 * @property {bigint} fee - The spend's fee (in satoshis).
 * @property {number} vsize - The spend's virtual size (in vbytes).
 * @property {string} to - The payment's recipient.
 * @property {bigint} value - The payment's amount (in satoshis).
 * @property {string} fundingTxid - The id of the deposit transaction the spend commits to.
 * @property {number} fundingVout - The index of the deposit output the spend commits to.
 * @property {bigint} fundingValue - The value of the deposit (in satoshis).
 * @property {bigint} tries - The number of candidates the signature search tried.
 * @property {PqsbBackend} backend - The backend that found the signature ('webgpu' or 'wasm').
 * @property {number} signedAt - The time the spend was signed, in milliseconds since the epoch.
 */

/**
 * Where signed spends are kept. A vault must never be signed twice, so `put`
 * must be durable before it resolves and `get` must find every spend `put`
 * kept, across restarts and devices. `put` keeps the first spend of an
 * address and ignores any later one.
 *
 * @typedef {Object} BtcPqvaultSpendStore
 * @property {(address: string) => Promise<BtcPqvaultSpend | null>} get - Returns the spend kept for the vault address, or null if there is none.
 * @property {(spend: BtcPqvaultSpend) => Promise<void>} put - Keeps the spend, unless the store already holds one for its address.
 */

/**
 * A deposit to a vault.
 *
 * @typedef {Object} BtcPqvaultDeposit
 * @property {string} txid - The id of the deposit transaction.
 * @property {number} vout - The index of the output that pays the vault.
 * @property {bigint} value - The value of the output (in satoshis).
 * @property {boolean} confirmed - True if the deposit transaction is in a block.
 * @property {number | null} blockHeight - The height of the including block, or null while unconfirmed.
 */

/**
 * The state of a vault:
 *   - 'empty': nothing received;
 *   - 'pending': the deposit it will spend is unconfirmed;
 *   - 'sealed': funded and confirmed, ready to spend;
 *   - 'signed': the spend is signed and stored, but not on the chain;
 *   - 'broadcast': the spend is in the mempool;
 *   - 'spent': the spend is in a block.
 *
 * @typedef {"empty" | "pending" | "sealed" | "signed" | "broadcast" | "spent"} BtcPqvaultState
 */

/**
 * The status of a vault.
 *
 * @typedef {Object} BtcPqvaultStatus
 * @property {string} address - The vault's address.
 * @property {BtcPqvaultLevel} level - The vault's security level.
 * @property {BtcPqvaultState} state - The vault's state.
 * @property {BtcPqvaultDeposit | null} funding - The deposit the vault spends, or null if it has none.
 * @property {BtcPqvaultDeposit[]} extraDeposits - Any other deposit: a vault spends one deposit only, so these stay locked.
 * @property {string | null} spentBy - The id of the transaction that spends the vault on the chain, or null.
 * @property {string | null} spentByOther - The id of a spend on the chain that is not the stored spend, or null.
 * @property {BtcPqvaultSpend | null} signed - The stored spend, or null if the vault has none.
 */

/**
 * The configuration of a vault wallet: the bitcoin wallet configuration
 * (client, network, retries, transactionMaxFee) plus the vault options.
 *
 * @typedef {Omit<BtcWalletConfig, 'bip'> & BtcPqvaultOptions} BtcPqvaultWalletConfig
 */

/**
 * The vault options of a vault wallet configuration.
 *
 * @typedef {Object} BtcPqvaultOptions
 * @property {PqsbClient} pqsbClient - The pqsb client that creates vaults and searches for their signatures. The caller owns it: the module never disposes it.
 * @property {BtcPqvaultLevel} [level] - The vaults' security level (default: 80).
 * @property {BtcPqvaultSpendStore} [spendStore] - Where signed spends are kept; required to sign.
 */

/**
 * The network settings of a vault wallet configuration.
 *
 * @typedef {Object} BtcPqvaultSettings
 * @property {BtcPqvaultNetwork} network - The network's name.
 * @property {Network} bitcoinNetwork - The bitcoinjs network.
 * @property {"mainnet" | "testnet" | "regtest"} pqsbNetwork - The pqsb network's name.
 * @property {BtcPqvaultLevel} level - The vaults' security level.
 * @property {number} coin - The coin type of the vault key path (0 on bitcoin, 1 on test networks).
 * @property {number} minConfirmations - The confirmations a deposit needs before the vault signs.
 */

/**
 * The bitcoin clients of a configuration.
 *
 * @typedef {Object} BtcPqvaultClients
 * @property {IBtcClient} client - The client to use: the only client, or a failover provider over the list.
 * @property {IBtcClient[]} clientList - Every client of the configuration.
 * @property {boolean[]} isExternal - For each client, true if it was passed in by the caller (the caller closes it).
 */

/**
 * A spend of a vault, planned before it is signed.
 *
 * @typedef {Object} BtcPqvaultSpendPlan
 * @property {BtcPqvaultDeposit} funding - The deposit the spend commits to.
 * @property {PqsbOutput} payment - The payment output.
 * @property {bigint} fee - The spend's fee (in satoshis).
 * @property {number} feeRate - The fee rate (in sat/vB).
 */

/**
 * A chain transaction of the vault's history, parsed.
 *
 * @typedef {Object} BtcPqvaultChainTx
 * @property {string} txid - The transaction's id.
 * @property {string} hex - The raw transaction, hex-encoded.
 * @property {Transaction} transaction - The bitcoinjs transaction.
 * @property {number | null} height - The height of the including block, or null while unconfirmed.
 */

/**
 * What the chain shows of a vault.
 *
 * @typedef {Object} BtcPqvaultInspection
 * @property {BtcPqvaultStatus} status - The vault's status.
 * @property {Map<string, BtcPqvaultChainTx>} transactions - The vault's transactions, by txid.
 */

const FINAL_CONFIRMATIONS = 6

const MAX_FEE_RATE = 2000

const DEFAULT_DUST = 546n

const DUST_BY_SCRIPT = [
  { length: 25, first: 0x76, dust: 546n },
  { length: 23, first: 0xa9, dust: 540n },
  { length: 22, first: 0x00, dust: 294n },
  { length: 34, first: 0x00, dust: 330n },
  { length: 34, first: 0x51, dust: 330n }
]

const LARGEST_STANDARD_OUTPUT = Uint8Array.from([0x00, 0x20, ...new Array(32).fill(0)])

/**
 * Returns the dust limit of Bitcoin Core's relay policy for an output script.
 *
 * @param {Uint8Array} script - The output script.
 * @returns {bigint} The dust limit (in satoshis).
 */
function dustLimit (script) {
  const rule = DUST_BY_SCRIPT.find(({ length, first }) => script.length === length && script[0] === first)

  return rule ? rule.dust : DEFAULT_DUST
}

/**
 * Returns true if two byte arrays hold the same bytes.
 *
 * @param {Uint8Array} a - The first array.
 * @param {Uint8Array} b - The second array.
 * @returns {boolean} True if the arrays are equal.
 */
function sameBytes (a, b) {
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}

/**
 * Returns the id of the transaction an input spends.
 *
 * @param {Uint8Array} hash - The input's hash (byte-reversed txid).
 * @returns {string} The txid.
 */
function txidOf (hash) {
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).reverse().join('')
}

/**
 * Orders deposits: earliest block first; in the same block (or in the
 * mempool), the largest value first, so a third party cannot displace a
 * deposit with dust sent in the same block. The txid only breaks ties.
 *
 * @param {BtcPqvaultDeposit} a - The first deposit.
 * @param {BtcPqvaultDeposit} b - The second deposit.
 * @returns {number} A negative number if a comes first, a positive one otherwise.
 */
function byChainOrder (a, b) {
  const ah = a.blockHeight ?? Number.MAX_SAFE_INTEGER
  const bh = b.blockHeight ?? Number.MAX_SAFE_INTEGER

  if (ah !== bh) {
    return ah - bh
  }

  if (a.value !== b.value) {
    return a.value > b.value ? -1 : 1
  }

  if (a.txid !== b.txid) {
    return a.txid < b.txid ? -1 : 1
  }

  return a.vout - b.vout
}

export default class WalletAccountReadOnlyBtcPqvault extends WalletAccountReadOnly {
  /**
   * Creates a new read-only vault account.
   *
   * @param {string} address - The vault's address.
   * @param {Omit<BtcPqvaultWalletConfig, 'transactionMaxFee'>} config - The configuration object.
   * @throws {ValueError} If the configuration is not valid, or the address is not a valid address of the network.
   */
  constructor (address, config) {
    super(address)

    const settings = resolveVaultSettings(config)

    try {
      btcAddress.toOutputScript(address, settings.bitcoinNetwork)
    } catch (error) {
      throw new ValueError(`'${address}' is not a valid ${settings.network} address.`, { cause: error })
    }

    /**
     * The read-only vault account configuration.
     *
     * @protected
     * @type {Omit<BtcPqvaultWalletConfig, 'transactionMaxFee'>}
     */
    this._config = config

    /**
     * The network settings of the vault.
     *
     * @protected
     * @type {BtcPqvaultSettings}
     */
    this._settings = settings

    /**
     * The pqsb client that searches for the vault's signature.
     *
     * @protected
     * @type {PqsbClient}
     */
    this._pqsb = config.pqsbClient

    /**
     * Where the vault's signed spend is kept, or undefined if none is configured.
     *
     * @protected
     * @type {BtcPqvaultSpendStore | undefined}
     */
    this._spendStore = config.spendStore

    const { client, clientList, isExternal } = createClients(config, settings.network)

    /**
     * A list of all the bitcoin clients.
     *
     * @protected
     * @type {IBtcClient[]}
     */
    this._clientList = clientList

    /**
     * A client to interact with the bitcoin network.
     *
     * @protected
     * @type {IBtcClient}
     */
    this._client = client

    /**
     * A list that maps each client to a flag that is true only if the client was externally provided.
     *
     * @protected
     * @type {boolean[]}
     */
    this._isExternalClient = isExternal
  }

  /**
   * The default poll cadence for {@link waitForTransaction}, in milliseconds. Set to 30 seconds to suit bitcoin's ~10-minute block time.
   *
   * @type {number}
   */
  get defaultWaitInterval () {
    return 30000
  }

  /**
   * The default time budget for {@link waitForTransaction}, in milliseconds. Set to 1 hour to allow for bitcoin's slower inclusion and confirmation.
   *
   * @type {number}
   */
  get defaultWaitTimeout () {
    return 3600000
  }

  /**
   * Returns the account balance for a specific token.
   *
   * Not supported on bitcoin: the blockchain has no token accounts.
   *
   * @param {string} tokenAddress - The smart contract address of the token.
   * @returns {Promise<bigint>} The token balance (in base unit).
   * @throws {UnsupportedOperationError} Always — the bitcoin blockchain doesn't support tokens.
   */
  async getTokenBalance (tokenAddress) {
    throw new UnsupportedOperationError('getTokenBalance(tokenAddress)')
  }

  /**
   * Quotes the costs of a transfer operation.
   *
   * Not supported on bitcoin: the blockchain has no token transfers to quote.
   *
   * @param {TransferOptions} options - The transfer's options.
   * @returns {Promise<Omit<TransferResult, 'hash'>>} The transfer's quotes.
   * @throws {UnsupportedOperationError} Always — the bitcoin blockchain doesn't support transfers.
   */
  async quoteTransfer (options) {
    throw new UnsupportedOperationError('quoteTransfer(options)')
  }

  /**
   * Returns a transaction's receipt.
   *
   * @deprecated Use {@link getTransaction} instead, which returns a normalized, finality-based receipt. The raw bitcoinjs transaction remains available on its `transaction` property.
   * @param {string} hash - The transaction's hash.
   * @returns {Promise<BtcTransactionReceipt | null>} The receipt, or null if the transaction has not been included in a block yet.
   * @throws {ValueError} If the hash is not a valid transaction hash.
   */
  async getTransactionReceipt (hash) {
    const receipt = await this.getTransaction(hash).catch(error => {
      if (error instanceof NoSuchElementError) {
        return null
      }

      throw error
    })

    if (!receipt || receipt.finality === 'pending') {
      return null
    }

    return receipt.transaction
  }

  /**
   * Returns a normalized, finality-based receipt for a transaction of the vault's history.
   *
   * @param {string} hash - The transaction's hash.
   * @returns {Promise<TransactionReceipt & BtcTransactionDetails>} The normalized receipt.
   * @throws {ValueError} If the hash is not a valid transaction hash.
   * @throws {NoSuchElementError} If no transaction has been found for the given hash.
   * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
   */
  async getTransaction (hash) {
    const txid = String(hash).trim().toLowerCase()

    if (!/^[0-9a-f]{64}$/.test(txid)) {
      throw new ValueError(`Invalid transaction hash: '${hash}'.`)
    }

    await this._ensureConnected()

    const history = await this._client.getHistory(await this.getAddress())
    const item = history.find(({ tx_hash: txHash }) => txHash.toLowerCase() === txid)

    if (!item) {
      throw new NoSuchElementError(`No transaction found for '${txid}'.`)
    }

    const { transaction, height } = await this._fetchChainTx(txid, item.height)

    if (height === null) {
      return { hash: txid, finality: 'pending', confirmations: 0, transaction }
    }

    const tip = await this._client.getBlockHeight()

    let confirmations = null

    if (tip && tip >= height) {
      confirmations = tip - height + 1
    }

    return {
      hash: txid,
      finality: confirmations !== null && confirmations >= FINAL_CONFIRMATIONS ? 'final' : 'confirmed',
      success: true,
      block: height,
      confirmations,
      transaction
    }
  }

  /**
   * Closes any internal connection with the server.
   */
  dispose () {
    for (const [i, isExternal] of this._isExternalClient.entries()) {
      if (!isExternal) {
        this._clientList[i].close()
      }
    }
  }

  /**
   * Ensures the client is connected.
   *
   * @protected
   * @returns {Promise<void>} Resolves once the client is connected.
   */
  async _ensureConnected () {
    await this._client.connect()
  }

  /**
   * Returns the vault's status: its state, the deposit it spends and its stored spend.
   *
   * @returns {Promise<BtcPqvaultStatus>} The vault's status.
   * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
   */
  async getVaultStatus () {
    const { status } = await this._inspect()

    return status
  }

  /**
   * Returns the account's bitcoin balance.
   *
   * A vault spends one deposit only, once: the balance is the value of that
   * deposit while it is confirmed and unspent, and 0 otherwise.
   *
   * @returns {Promise<bigint>} The bitcoin balance (in satoshis).
   * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
   */
  async getBalance () {
    const { state, funding } = await this.getVaultStatus()

    if (funding && (state === 'sealed' || state === 'signed')) {
      return funding.value
    }

    return 0n
  }

  /**
   * Quotes the costs of a send transaction operation.
   *
   * @param {BtcTransaction} tx - The transaction.
   * @returns {Promise<Omit<TransactionResult, 'hash'>>} The transaction's quotes.
   * @throws {ValueError} If the recipient or the amount is not valid, the amount doesn't clear the dust limit, or the
   *   payment would leave an unspendable remainder above the dust limit.
   * @throws {TransactionError} If the vault has no confirmed deposit, is already signed or spent, or its deposit doesn't
   *   cover the amount and its fees.
   * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
   */
  async quoteSendTransaction ({ to, value, feeRate, confirmationTarget = 1 }) {
    const { status } = await this._inspect()

    const { fee } = await this._planVaultSpend({ to, value, feeRate, confirmationTarget }, this._spendableFunding(status))

    return { fee }
  }

  /**
   * Returns an estimation of the maximum spendable amount (in satoshis) that can be sent in
   * a single transaction, after subtracting estimated transaction fees.
   *
   * A vault spends its whole deposit, so the result never has change. The fee
   * is estimated for the largest standard output (P2WSH / P2TR).
   *
   * @param {Object} [opts] - Options.
   * @param {number | bigint} [opts.feeRate] - Fee rate in sat/vB. If omitted, estimated via the client.
   * @returns {Promise<BtcMaxSpendableResult>} The estimated maximum spendable result.
   * @throws {ValueError} If the fee rate is not valid.
   * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
   */
  async getMaxSpendable (opts = {}) {
    const { status } = await this._inspect()

    const { funding, state } = status

    if (!funding || state !== 'sealed') {
      return { amount: 0n, fee: 0n, changeValue: 0n }
    }

    const feeRate = await this._getFeeRate(opts.feeRate, 1)

    const { vsize } = await this._pqsb.estimateSpend(this._settings.level, [{ scriptPubKey: LARGEST_STANDARD_OUTPUT, value: funding.value }])

    const fee = BigInt(Math.ceil(vsize * feeRate))
    const amount = funding.value - fee

    if (amount <= dustLimit(LARGEST_STANDARD_OUTPUT)) {
      return { amount: 0n, fee: 0n, changeValue: 0n }
    }

    return { amount, fee, changeValue: 0n }
  }

  /**
   * Reads the vault's history from the client and works out its status.
   *
   * @protected
   * @returns {Promise<BtcPqvaultInspection>} The vault's status and transactions.
   * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
   */
  async _inspect () {
    await this._ensureConnected()

    const address = await this.getAddress()

    const [history, signed] = await Promise.all([
      this._client.getHistory(address),
      this._spendStore ? this._spendStore.get(address) : null
    ])

    const items = [...new Map(history.map(item => [item.tx_hash.toLowerCase(), item])).values()]
    const transactions = new Map()

    for (const tx of await Promise.all(items.map(item => this._fetchChainTx(item.tx_hash.toLowerCase(), item.height)))) {
      transactions.set(tx.txid, tx)
    }

    const script = btcAddress.toOutputScript(address, this._settings.bitcoinNetwork)
    const deposits = []

    for (const { txid, transaction, height } of transactions.values()) {
      transaction.outs.forEach((out, vout) => {
        if (sameBytes(out.script, script)) {
          deposits.push({ txid, vout, value: BigInt(out.value), confirmed: height !== null, blockHeight: height })
        }
      })
    }

    const outpoints = new Set(deposits.map(({ txid, vout }) => `${txid}:${vout}`))
    const spender = [...transactions.values()]
      .find(({ transaction }) => transaction.ins.some(input => outpoints.has(`${txidOf(input.hash)}:${input.index}`)))

    let funding = null

    if (signed) {
      funding = deposits.find(({ txid, vout }) => txid === signed.fundingTxid && vout === signed.fundingVout) ?? null
    } else {
      const sorted = [...deposits].sort(byChainOrder)
      funding = sorted.find(({ confirmed }) => confirmed) ?? sorted[0] ?? null
    }

    const spentBy = spender ? spender.txid : null

    /** @type {BtcPqvaultState} */
    let state = 'empty'

    if (spender) {
      state = spender.height !== null ? 'spent' : 'broadcast'
    } else if (signed) {
      state = 'signed'
    } else if (funding) {
      state = funding.confirmed ? 'sealed' : 'pending'
    }

    const status = {
      address,
      level: this._settings.level,
      state,
      funding,
      extraDeposits: deposits.filter(deposit => deposit !== funding),
      spentBy,
      spentByOther: spentBy !== null && spentBy !== signed?.txid ? spentBy : null,
      signed
    }

    return { status, transactions }
  }

  /**
   * Fetches and parses a transaction of the vault's history.
   *
   * @protected
   * @param {string} txid - The transaction's id.
   * @param {number} height - The height the client reports (0 or negative while unconfirmed).
   * @returns {Promise<BtcPqvaultChainTx>} The parsed transaction.
   * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
   */
  async _fetchChainTx (txid, height) {
    const hex = await this._client.getTransaction(txid)

    let transaction

    try {
      transaction = Transaction.fromHex(hex)
    } catch (error) {
      throw new ProviderError(`The client returned an invalid transaction for '${txid}'.`, {
        reason: ProviderErrorReason.INTERNAL_SERVER_ERROR,
        cause: error
      })
    }

    if (transaction.getId() !== txid) {
      throw new ProviderError(`The client returned a transaction that doesn't match '${txid}'.`, {
        reason: ProviderErrorReason.INTERNAL_SERVER_ERROR
      })
    }

    return { txid, hex, transaction, height: height > 0 ? height : null }
  }

  /**
   * Returns the deposit a new spend of the vault would commit to.
   *
   * @protected
   * @param {BtcPqvaultStatus} status - The vault's status.
   * @returns {BtcPqvaultDeposit} The deposit.
   * @throws {TransactionError} If the vault has no confirmed deposit, or is already signed or spent.
   */
  _spendableFunding (status) {
    if (status.spentByOther !== null) {
      throw new VaultSpentError(status.spentByOther)
    }

    if (status.signed !== null) {
      throw new VaultAlreadySignedError(status.signed.txid)
    }

    if (status.funding === null) {
      throw new TransactionError('No unspent outputs available.', {
        reason: TransactionErrorReason.INSUFFICIENT_BALANCE
      })
    }

    if (!status.funding.confirmed) {
      throw new TransactionError('The vault deposit is not confirmed yet.', {
        reason: VaultErrorReason.UNCONFIRMED_DEPOSIT
      })
    }

    return status.funding
  }

  /**
   * Returns the fee rate of a spend.
   *
   * @protected
   * @param {number | bigint | undefined} feeRate - The fee rate (in sat/vB), or undefined to estimate it via the client.
   * @param {number} confirmationTarget - The confirmation target (in blocks) of the estimation.
   * @returns {Promise<number>} The fee rate (in sat/vB).
   * @throws {ValueError} If the fee rate is not between 1 and 2,000 sat/vB.
   */
  async _getFeeRate (feeRate, confirmationTarget) {
    let rate = Number(feeRate)

    if (!feeRate) {
      const feeEstimate = await this._client.estimateFee(confirmationTarget)
      rate = Math.max(Math.round(Number(feeEstimate) * 100_000), 1)
    }

    if (!Number.isFinite(rate) || rate < 1 || rate > MAX_FEE_RATE) {
      throw new ValueError(`The fee rate must be between 1 and ${MAX_FEE_RATE} sat/vB.`)
    }

    return rate
  }

  /**
   * Plans a spend of the vault: its payment and fee. A vault never pays
   * change: a remainder up to the dust limit is added to the fee, and a
   * larger one is refused.
   *
   * @protected
   * @param {BtcTransaction} tx - The transaction.
   * @param {BtcPqvaultDeposit} funding - The deposit the spend commits to.
   * @returns {Promise<BtcPqvaultSpendPlan>} The planned spend.
   * @throws {ValueError} If the recipient or the amount is not valid, the amount doesn't clear the dust limit, or the
   *   payment would leave an unspendable remainder above the dust limit.
   * @throws {TransactionError} If the deposit doesn't cover the amount and its fees.
   */
  async _planVaultSpend ({ to, value, feeRate, confirmationTarget = 1 }, funding) {
    const amount = this._toAmount(value)
    const script = this._scriptFor(to)
    const dust = dustLimit(script)

    if (amount <= dust) {
      throw new ValueError(`The amount must be bigger than the dust limit (= ${dust}).`)
    }

    const rate = await this._getFeeRate(feeRate, confirmationTarget)
    const payment = { scriptPubKey: script, value: amount }

    const { vsize } = await this._pqsb.estimateSpend(this._settings.level, [payment])

    const fee = BigInt(Math.ceil(vsize * rate))
    const rest = funding.value - amount - fee

    if (rest < 0n) {
      throw new TransactionError('Insufficient balance to send the transaction.', {
        reason: TransactionErrorReason.INSUFFICIENT_BALANCE
      })
    }

    if (rest > dust) {
      throw new ValueError(`The payment leaves ${rest} satoshis that the vault could never spend; send getMaxSpendable().amount instead.`)
    }

    return { funding, payment, fee: fee + rest, feeRate: rate }
  }

  /**
   * Returns the output script of a payment's recipient.
   *
   * @protected
   * @param {string} to - The recipient's address.
   * @returns {Uint8Array} The output script.
   * @throws {ValueError} If the address is not valid, or is the vault's own address.
   */
  _scriptFor (to) {
    let script

    try {
      script = btcAddress.toOutputScript(to, this._settings.bitcoinNetwork)
    } catch (error) {
      throw new ValueError(`'${to}' is not a valid ${this._settings.network} address.`, { cause: error })
    }

    if (sameBytes(script, btcAddress.toOutputScript(this._address, this._settings.bitcoinNetwork))) {
      throw new ValueError('A vault cannot pay itself.')
    }

    return script
  }

  /**
   * Converts an amount to satoshis.
   *
   * @protected
   * @param {number | bigint} value - The amount (in satoshis).
   * @returns {bigint} The amount.
   * @throws {ValueError} If the amount is not a whole, non-negative number of satoshis.
   */
  _toAmount (value) {
    if (typeof value === 'bigint' && value >= 0n) {
      return value
    }

    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
      return BigInt(value)
    }

    throw new ValueError('The amount must be a whole number of satoshis.')
  }
}
