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

import * as bip39 from 'bip39'

import { HDKey } from '@scure/bip32'

import { PqsbError } from '@blockvault-ai/pqsb'

import {
  AssertionError,
  DisposalError,
  MaximumFeeExceededError,
  TransactionError,
  UnsupportedOperationError,
  ValueError
} from '@tetherto/wdk-wallet'

import { address as btcAddress, Transaction } from 'bitcoinjs-lib'

import { VaultAlreadySignedError, VaultErrorReason, VaultSpentError } from './errors.js'

import { resolveVaultSettings } from './internal/vault-config.js'

import WalletAccountReadOnlyBtcPqvault from './wallet-account-read-only-btc-pqvault.js'

/** @typedef {import('@tetherto/wdk-wallet').IWalletAccount} IWalletAccount */

/** @typedef {import('@tetherto/wdk-wallet').KeyPair} KeyPair */
/** @typedef {import('@tetherto/wdk-wallet').TransactionResult} TransactionResult */
/** @typedef {import('@tetherto/wdk-wallet').TransferOptions} TransferOptions */
/** @typedef {import('@tetherto/wdk-wallet').TransferResult} TransferResult */

/** @typedef {import('@tetherto/wdk-wallet-btc').BtcTransaction} BtcTransaction */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcTransfer} BtcTransfer */

/** @typedef {import('@blockvault-ai/pqsb').PqsbProgress} PqsbProgress */

/** @typedef {import('./wallet-account-read-only-btc-pqvault.js').BtcPqvaultWalletConfig} BtcPqvaultWalletConfig */
/** @typedef {import('./wallet-account-read-only-btc-pqvault.js').BtcPqvaultSpend} BtcPqvaultSpend */
/** @typedef {import('./wallet-account-read-only-btc-pqvault.js').BtcPqvaultDeposit} BtcPqvaultDeposit */

/**
 * The options of a vault signature.
 *
 * @typedef {Object} BtcPqvaultSignOptions
 * @property {(progress: PqsbProgress) => void} [onProgress] - Called with the search's progress while the signature is searched for.
 */

const VAULT_PURPOSE = 9393

const HARDENED = 0x80000000

const MAX_INDEX = 2 ** 31 - 1

const POLLING_INTERVAL = 300

const COINBASE_TXID = '0'.repeat(64)

const OP_RETURN = 0x6a

/**
 * The tail of the signature queue of each vault, by network and address.
 *
 * @type {Map<string, Promise<void>>}
 */
const signingQueues = new Map()

/**
 * Runs the work after every earlier work queued for the same key, so two
 * signatures of one vault never run at the same time in this JS realm.
 *
 * @template {unknown} T
 * @param {string} key - The queue's key.
 * @param {() => Promise<T>} work - The work.
 * @returns {Promise<T>} The work's result.
 */
async function withSigningQueue (key, work) {
  const previous = signingQueues.get(key) ?? Promise.resolve()

  let release
  const current = new Promise(resolve => { release = resolve })
  const tail = previous.then(() => current)

  signingQueues.set(key, tail)

  await previous

  try {
    return await work()
  } finally {
    release()

    if (signingQueues.get(key) === tail) {
      signingQueues.delete(key)
    }
  }
}

/**
 * Returns the index of a vault's relative derivation path.
 *
 * @param {string} path - The relative derivation path (e.g. "0'").
 * @returns {number} The vault's index.
 * @throws {ValueError} If the path is not a hardened index.
 */
function indexOf (path) {
  const match = /^(\d+)'$/.exec(path)

  const index = match ? Number(match[1]) : NaN

  if (!Number.isSafeInteger(index) || index > MAX_INDEX) {
    throw new ValueError(`Invalid vault path: '${path}' (expected a hardened index, e.g. "0'").`)
  }

  return index
}

/**
 * Derives a vault key: the private key at m/9393'/coin'/index' of the seed.
 * Every node on the way is wiped; the caller owns the returned copy.
 *
 * @param {Uint8Array} seed - The BIP-32 master seed.
 * @param {number} coin - The coin type (0 on bitcoin, 1 on test networks).
 * @param {number} index - The vault's index.
 * @returns {Uint8Array} The 32-byte vault key.
 */
function deriveVaultKey (seed, coin, index) {
  const nodes = [HDKey.fromMasterSeed(seed)]

  try {
    for (const step of [VAULT_PURPOSE, coin, index]) {
      nodes.push(nodes[nodes.length - 1].deriveChild(step + HARDENED))
    }

    return Uint8Array.from(nodes[nodes.length - 1].privateKey)
  } finally {
    for (const node of nodes) {
      node.wipePrivateData()
    }
  }
}

/**
 * Encodes bytes as hex.
 *
 * @param {Uint8Array} bytes - The bytes.
 * @returns {string} The hex string.
 */
function toHex (bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Decodes a hex string.
 *
 * @param {string} hex - The hex string.
 * @returns {Uint8Array} The bytes.
 */
function fromHex (hex) {
  return Uint8Array.from(hex.match(/../g), pair => Number.parseInt(pair, 16))
}

/** @implements {IWalletAccount<string>} */
export default class WalletAccountBtcPqvault extends WalletAccountReadOnlyBtcPqvault {
  /**
   * Creates a new vault account. Use {@link WalletAccountBtcPqvault.at}.
   *
   * @private
   * @param {Uint8Array} vaultKey - The vault key.
   * @param {string} address - The vault's address.
   * @param {string} path - The vault key's full derivation path.
   * @param {BtcPqvaultWalletConfig} config - The configuration object.
   */
  constructor (vaultKey, address, path, config) {
    super(address, config)

    /**
     * The wallet account configuration.
     *
     * @protected
     * @type {BtcPqvaultWalletConfig}
     */
    this._config = config

    /** @private */
    this._vaultKey = vaultKey

    /** @private */
    this._path = path
  }

  /**
   * Creates a new vault account: vault `index` of the seed, whose key is at m/9393'/coin'/index'.
   *
   * @example
   * // For mainnet (bitcoin): m/9393'/0'/1'
   * // For testnet or regtest: m/9393'/1'/1'
   * const account = await WalletAccountBtcPqvault.at(seed, "1'", config);
   * @param {string | Uint8Array} seed - A [BIP-39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) mnemonic seed phrase, or a raw BIP-32 master seed (16-64 bytes).
   * @param {string} path - The derivation path suffix: the vault's hardened index (e.g. "0'").
   * @param {BtcPqvaultWalletConfig} config - The configuration object.
   * @returns {Promise<WalletAccountBtcPqvault>} The vault account.
   * @throws {ValueError} If the seed phrase, the path or the configuration is not valid.
   */
  static async at (seed, path, config) {
    if (typeof seed === 'string') {
      if (!bip39.validateMnemonic(seed)) {
        throw new ValueError('The seed phrase is invalid.')
      }

      seed = bip39.mnemonicToSeedSync(seed)
    }

    const index = indexOf(path)
    const { coin, level, pqsbNetwork } = resolveVaultSettings(config)
    const vaultKey = deriveVaultKey(seed, coin, index)

    try {
      const { address } = await config.pqsbClient.createVault({ vaultKey: vaultKey.slice(), level, network: pqsbNetwork })

      return new WalletAccountBtcPqvault(vaultKey, address, `m/${VAULT_PURPOSE}'/${coin}'/${index}'`, config)
    } catch (error) {
      vaultKey.fill(0)

      throw error
    }
  }

  /**
   * The derivation path's index of this account.
   *
   * @type {number}
   */
  get index () {
    return indexOf(this._path.split('/').pop())
  }

  /**
   * The derivation path of this account.
   *
   * @type {string}
   */
  get path () {
    return this._path
  }

  /**
   * The account's key pair, or null if the account's signer does not allow
   * retrieving key material. A vault key has no public key, and never leaves
   * the account: it is always null.
   *
   * @type {KeyPair | null}
   */
  get keyPair () {
    return null
  }

  /**
   * True if the account has been disposed.
   *
   * @type {boolean}
   */
  get disposed () {
    return this._vaultKey === null
  }

  /**
   * Signs a message.
   *
   * Not supported: a vault has no public key that could sign messages.
   *
   * @param {string} message - The message to sign.
   * @returns {Promise<string>} The message's signature.
   * @throws {UnsupportedOperationError} Always — vaults don't sign messages.
   */
  async sign (message) {
    throw new UnsupportedOperationError('sign(message)')
  }

  /**
   * Signs a transaction: the vault's one spend. The spend is kept by the
   * spend store before the method returns. Signing the same payment again
   * returns the stored spend; any other payment is refused.
   *
   * @param {BtcTransaction} tx - The transaction to sign.
   * @param {BtcPqvaultSignOptions} [options] - The signature's options.
   * @returns {Promise<string>} The signed raw transaction as a hex string.
   * @throws {MaximumFeeExceededError} If the transaction's cost exceeds the maximum transaction fee option.
   * @throws {ValueError} If no spend store is configured, the recipient or the amount is not valid, the amount doesn't
   *   clear the dust limit, or the payment would leave an unspendable remainder above the dust limit.
   * @throws {TransactionError} If the vault has no deposit with enough confirmations, is already signed or spent, its
   *   deposit doesn't cover the amount and its fees, the search is cancelled or fails, or the store doesn't keep the
   *   spend.
   * @throws {DisposalError} If the account has been disposed.
   */
  async signTransaction (tx, options = {}) {
    this._getVaultKey()

    if (!this._spendStore) {
      throw new ValueError('Signing requires a spend store (config.spendStore): a lost spend could sign the vault twice.')
    }

    return await withSigningQueue(`${this._settings.network}:${this._address}`, () => this._signOnce(tx, options))
  }

  /**
   * Quotes the costs of a send transaction operation.
   *
   * @param {BtcTransaction | string} tx - The transaction, or the stored spend's signed raw transaction as a hex string.
   * @returns {Promise<Omit<TransactionResult, 'hash'>>} The transaction's quotes.
   * @throws {ValueError} If the hex is not the stored spend, the recipient or the amount is not valid, the amount
   *   doesn't clear the dust limit, or the payment would leave an unspendable remainder above the dust limit.
   * @throws {TransactionError} If the vault has no confirmed deposit, is already signed or spent, or its deposit doesn't
   *   cover the amount and its fees.
   */
  async quoteSendTransaction (tx) {
    if (typeof tx === 'string') {
      const { fee } = await this._getStoredSpend(tx)

      return { fee }
    }

    return await super.quoteSendTransaction(tx)
  }

  /**
   * Sends a transaction: signs the vault's one spend (or takes the stored
   * one) and broadcasts it. Broadcasting the stored spend again is safe.
   *
   * @param {BtcTransaction | string} tx - The transaction, or the stored spend's signed raw transaction as a hex string.
   * @param {number} [timeoutMs] - Maximum milliseconds to poll for the spent deposit to disappear from unspent outputs after broadcast (default: 10,000).
   * @returns {Promise<TransactionResult>} The transaction's result.
   * @throws {MaximumFeeExceededError} If the transaction's cost exceeds the maximum transaction fee option.
   * @throws {ValueError} If no spend store is configured, the hex is not the stored spend, the recipient or the amount
   *   is not valid, the amount doesn't clear the dust limit, or the payment would leave an unspendable remainder above
   *   the dust limit.
   * @throws {TransactionError} If the vault has no deposit with enough confirmations, is already signed or spent by
   *   another transaction, its deposit doesn't cover the amount and its fees, the deposit the spend commits to is no
   *   longer on the chain, the search is cancelled or fails, or the store doesn't keep the spend.
   * @throws {DisposalError} If the account has been disposed.
   */
  async sendTransaction (tx, timeoutMs = 10000) {
    this._getVaultKey()

    let hex = tx

    if (typeof tx !== 'string') {
      hex = await this.signTransaction(tx)
    }

    const spend = await this._getStoredSpend(hex)

    if (this._config.transactionMaxFee !== undefined && spend.fee > BigInt(this._config.transactionMaxFee)) {
      throw new MaximumFeeExceededError('Exceeded maximum fee cost for transaction operation.')
    }

    const { status } = await this._inspect()

    if (status.spentBy === spend.txid) {
      return { hash: spend.txid, fee: spend.fee }
    }

    if (status.spentBy !== null) {
      throw new VaultSpentError(status.spentBy)
    }

    const { funding } = status

    if (!funding || funding.txid !== spend.fundingTxid || funding.vout !== spend.fundingVout) {
      throw new TransactionError('The deposit the spend commits to is no longer on the chain; the spend was not broadcast.', {
        reason: VaultErrorReason.DEPOSIT_MISSING
      })
    }

    await this._checkConfirmations(funding)

    await this._client.broadcast(spend.hex)

    const address = await this.getAddress()
    const outpoint = `${spend.fundingTxid}:${spend.fundingVout}`

    for (let retries = Math.ceil(timeoutMs / POLLING_INTERVAL); retries > 0; retries -= 1) {
      await new Promise(resolve => setTimeout(resolve, POLLING_INTERVAL))

      const unspent = await this._client.listUnspent(address)

      if (!unspent.some(({ tx_hash: txHash, tx_pos: txPos }) => `${txHash}:${txPos}` === outpoint)) {
        break
      }
    }

    return { hash: spend.txid, fee: spend.fee }
  }

  /**
   * Stops a running signature search. The search's signTransaction call
   * rejects with a TransactionError whose reason is SIGNING_CANCELLED.
   *
   * @returns {Promise<boolean>} True if a search was running.
   */
  async cancel () {
    return await this._pqsb.cancel()
  }

  /**
   * Transfers a token to another address.
   *
   * Not supported on bitcoin: the blockchain has no tokens to transfer.
   *
   * @param {TransferOptions} options - The transfer's options.
   * @returns {Promise<TransferResult>} The transfer's result.
   * @throws {UnsupportedOperationError} Always — the bitcoin blockchain doesn't support transfers.
   */
  async transfer (options) {
    throw new UnsupportedOperationError('transfer(options)')
  }

  /**
   * Returns the bitcoin transfers history of the account: the deposits to the vault (incoming) and the payment of its
   * spend (outgoing), in the order of the client's history. Null-data (OP_RETURN) outputs carry no value and are not
   * transfers.
   *
   * @param {Object} [options] - The options.
   * @param {"incoming" | "outgoing" | "all"} [options.direction] - If set, only returns transfers with the given direction (default: "all").
   * @param {number} [options.limit] - The number of transfers to return (default: 10).
   * @param {number} [options.skip] - The number of transfers to skip (default: 0).
   * @returns {Promise<BtcTransfer[]>} The bitcoin transfers.
   * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
   */
  async getTransfers (options = {}) {
    const { direction = 'all', limit = 10, skip = 0 } = options

    await this._ensureConnected()

    const address = await this.getAddress()
    const network = this._settings.bitcoinNetwork
    const ownScript = toHex(btcAddress.toOutputScript(address, network))
    const history = await this._client.getHistory(address)
    const transactions = new Map()

    const fetchTransaction = async (txid, height) => {
      if (!transactions.has(txid)) {
        transactions.set(txid, this._fetchChainTx(txid, height))
      }

      return (await transactions.get(txid)).transaction
    }

    const transfers = []

    for (const item of history.slice(skip)) {
      if (transfers.length >= limit) break

      const txid = item.tx_hash.toLowerCase()
      const tx = await fetchTransaction(txid, item.height)

      const prevOutputs = await Promise.all(tx.ins.map(async (input) => {
        const prevTxid = toHex(Uint8Array.from(input.hash).reverse())

        if (prevTxid === COINBASE_TXID) {
          return null
        }

        return (await fetchTransaction(prevTxid, 0)).outs[input.index] ?? null
      }))

      let totalInputValue = 0n
      let isOutgoingTx = false

      for (const prevOutput of prevOutputs) {
        if (prevOutput) {
          totalInputValue += BigInt(prevOutput.value)
          isOutgoingTx = isOutgoingTx || toHex(prevOutput.script) === ownScript
        }
      }

      const totalOutputValue = tx.outs.reduce((sum, out) => sum + BigInt(out.value), 0n)
      const fee = totalInputValue > 0n ? totalInputValue - totalOutputValue : null

      for (const [vout, out] of tx.outs.entries()) {
        const isOwnOutput = toHex(out.script) === ownScript

        if (isOwnOutput === isOutgoingTx || out.script[0] === OP_RETURN) continue

        const transferDirection = isOwnOutput ? 'incoming' : 'outgoing'

        if (direction !== 'all' && direction !== transferDirection) continue

        let recipient = null

        try {
          recipient = btcAddress.fromOutputScript(out.script, network)
        } catch {
          recipient = null
        }

        transfers.push({
          txid,
          height: item.height,
          value: BigInt(out.value),
          vout,
          direction: transferDirection,
          recipient,
          fee,
          address
        })

        if (transfers.length >= limit) break
      }
    }

    return transfers
  }

  /**
   * Returns a read-only copy of the account.
   *
   * @returns {Promise<WalletAccountReadOnlyBtcPqvault>} The read-only account.
   */
  async toReadOnlyAccount () {
    if (!this._readOnlyAccount) {
      const { transactionMaxFee, ...config } = this._config

      /** @private */
      this._readOnlyAccount = new WalletAccountReadOnlyBtcPqvault(this._address, { ...config, client: this._client })
    }

    return this._readOnlyAccount
  }

  /**
   * Disposes the wallet account, erasing the vault key from memory and closing the internal connections with the server.
   */
  dispose () {
    if (this._vaultKey) {
      this._vaultKey.fill(0)
      this._vaultKey = null
    }

    super.dispose()
  }

  /** @private */
  _getVaultKey () {
    if (!this._vaultKey) {
      throw new DisposalError('The wallet account has been disposed.')
    }

    return this._vaultKey
  }

  /** @private */
  async _getStoredSpend (hex) {
    const spend = this._spendStore ? await this._spendStore.get(this._address) : null

    if (!spend || spend.hex !== String(hex).trim().toLowerCase()) {
      throw new ValueError('Only the spend kept by the spend store can be quoted or broadcast.')
    }

    return spend
  }

  /** @private */
  async _checkConfirmations (funding) {
    const needed = this._settings.minConfirmations

    let confirmations = 0

    if (funding.blockHeight !== null) {
      const tip = await this._client.getBlockHeight()

      if (Number.isSafeInteger(tip) && tip >= funding.blockHeight) {
        confirmations = tip - funding.blockHeight + 1
      }
    }

    if (confirmations < needed) {
      throw new TransactionError(`The vault deposit has ${confirmations} confirmation(s); ${needed} needed.`, {
        reason: VaultErrorReason.UNCONFIRMED_DEPOSIT
      })
    }
  }

  /** @private */
  async _signOnce (tx, options) {
    const vaultKey = this._getVaultKey()
    const address = this._address
    const amount = this._toAmount(tx.value)

    const stored = await this._spendStore.get(address)

    if (stored) {
      if (stored.to === tx.to && stored.value === amount) {
        return stored.hex
      }

      throw new VaultAlreadySignedError(stored.txid)
    }

    const { status, transactions } = await this._inspect()

    if (status.spentBy !== null) {
      throw new VaultSpentError(status.spentBy)
    }

    const plan = await this._planVaultSpend(tx, this._spendableFunding(status))

    await this._checkConfirmations(plan.funding)

    if (this._config.transactionMaxFee !== undefined && plan.fee > BigInt(this._config.transactionMaxFee)) {
      throw new MaximumFeeExceededError('Exceeded maximum fee cost for transaction operation.')
    }

    const { level, network, pqsbNetwork } = this._settings

    let result

    try {
      result = await this._pqsb.spendVault({
        vaultKey: vaultKey.slice(),
        level,
        network: pqsbNetwork,
        fundingTx: fromHex(transactions.get(plan.funding.txid).hex),
        vout: plan.funding.vout,
        outputs: [plan.payment],
        maxFee: plan.fee
      }, options.onProgress)
    } catch (error) {
      if (error instanceof PqsbError) {
        const reason = error.code === 'CANCELLED' ? VaultErrorReason.SIGNING_CANCELLED : VaultErrorReason.SIGNING_FAILED

        throw new TransactionError(`The signature search failed: ${error.message}`, { reason, cause: error })
      }

      throw error
    }

    this._verifySpend(result.tx, result.txid, plan)

    const spend = {
      address,
      path: this._path,
      level,
      network,
      txid: result.txid,
      hex: toHex(result.tx),
      fee: plan.fee,
      vsize: result.vsize,
      to: tx.to,
      value: amount,
      fundingTxid: plan.funding.txid,
      fundingVout: plan.funding.vout,
      fundingValue: plan.funding.value,
      tries: result.tries,
      backend: result.backend,
      signedAt: Date.now()
    }

    await this._spendStore.put(spend)

    const kept = await this._spendStore.get(address)

    if (!kept) {
      throw new TransactionError('The spend store did not keep the signed spend; it was not broadcast.', {
        reason: VaultErrorReason.SPEND_NOT_STORED
      })
    }

    if (kept.txid !== spend.txid) {
      throw new VaultAlreadySignedError(kept.txid)
    }

    return spend.hex
  }

  /** @private */
  _verifySpend (bytes, txid, { funding, payment, fee }) {
    const transaction = Transaction.fromBuffer(bytes)
    const paid = transaction.outs.reduce((sum, out) => sum + BigInt(out.value), 0n)
    const pays = transaction.outs.some(out => BigInt(out.value) === payment.value && toHex(out.script) === toHex(payment.scriptPubKey))
    const input = transaction.ins[0]

    if (transaction.getId() !== txid || transaction.ins.length !== 1 || !pays || funding.value - paid !== fee ||
        toHex(Uint8Array.from(input.hash).reverse()) !== funding.txid || input.index !== funding.vout) {
      throw new AssertionError('The signed spend does not match the planned spend.')
    }
  }
}
