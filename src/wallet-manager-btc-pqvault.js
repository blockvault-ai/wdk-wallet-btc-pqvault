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

import WalletManager, { DisposalError, InvalidSignerError } from '@tetherto/wdk-wallet'

import WalletAccountBtcPqvault from './wallet-account-btc-pqvault.js'

import { createClients, resolveVaultSettings } from './internal/vault-config.js'

/** @typedef {import('@tetherto/wdk-wallet').FeeRates} FeeRates */

/** @typedef {import('@tetherto/wdk-wallet-btc').IBtcClient} IBtcClient */

/** @typedef {import('./wallet-account-read-only-btc-pqvault.js').BtcPqvaultWalletConfig} BtcPqvaultWalletConfig */

const MEMPOOL_SPACE_URL = 'https://mempool.space'

export default class WalletManagerBtcPqvault extends WalletManager {
  /**
   * Creates a new wallet manager of post-quantum vaults for the bitcoin blockchain.
   *
   * @param {string | Uint8Array} seed - A [BIP-39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) mnemonic seed phrase, or a raw BIP-32 master seed (16-64 bytes).
   * @param {BtcPqvaultWalletConfig} config - The configuration object.
   * @throws {ValueError} If the seed phrase or the configuration is not valid.
   * @throws {InvalidSignerError} If a signer is given instead of a seed: vault keys are derived from the seed.
   */
  constructor (seed, config) {
    super(seed, config)

    if (!this.seed) {
      throw new InvalidSignerError('Vault keys are derived from a seed: pass a seed phrase or a BIP-32 master seed.')
    }

    const { network } = resolveVaultSettings(config)

    /**
     * The vault wallet configuration.
     *
     * @protected
     * @type {BtcPqvaultWalletConfig}
     */
    this._config = config

    const { client, clientList, isExternal } = createClients(config, network)

    /**
     * A list of all the bitcoin clients.
     *
     * @protected
     * @type {IBtcClient[]}
     */
    this._clientList = clientList

    /**
     * A client to interact with the bitcoin network, shared by the vaults.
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

    /** @private */
    this._openings = new Map()
  }

  /**
   * Returns the vault at a specific index, whose key is at m/9393'/coin'/index'.
   *
   * @example
   * // Returns the vault with derivation path
   * // For mainnet (bitcoin): m/9393'/0'/1'
   * // For testnet or regtest: m/9393'/1'/1'
   * const account = await wallet.getAccount(1);
   * @param {number} [index] - The index of the vault to get (default: 0).
   * @returns {Promise<WalletAccountBtcPqvault>} The vault account.
   * @throws {ValueError} If the index is not valid.
   * @throws {DisposalError} If the wallet manager has been disposed.
   */
  async getAccount (index = 0) {
    return await this.getAccountByPath(`${index}'`)
  }

  /**
   * Returns the vault at a specific derivation path.
   *
   * @example
   * // Returns the vault with derivation path:
   * // For mainnet (bitcoin): m/9393'/0'/1'
   * // For testnet or regtest: m/9393'/1'/1'
   * const account = await wallet.getAccountByPath("1'");
   * @param {string} path - The derivation path suffix: the vault's hardened index (e.g. "0'").
   * @returns {Promise<WalletAccountBtcPqvault>} The vault account.
   * @throws {ValueError} If the path is not valid.
   * @throws {DisposalError} If the wallet manager has been disposed.
   */
  async getAccountByPath (path) {
    if (this.disposed) {
      throw new DisposalError('The wallet manager has been disposed.')
    }

    if (this._accounts[path]) {
      return this._accounts[path]
    }

    if (!this._openings.has(path)) {
      const opening = WalletAccountBtcPqvault.at(this.seed, path, { ...this._config, client: this._client })
        .finally(() => this._openings.delete(path))

      this._openings.set(path, opening)
    }

    const account = await this._openings.get(path)

    if (this.disposed) {
      account.dispose()

      throw new DisposalError('The wallet manager has been disposed.')
    }

    this._accounts[path] = account

    return account
  }

  /**
   * Returns the current fee rates.
   *
   * @returns {Promise<FeeRates>} The fee rates (in satoshis).
   */
  async getFeeRates () {
    const response = await fetch(`${MEMPOOL_SPACE_URL}/api/v1/fees/recommended`)

    const { fastestFee, hourFee } = await response.json()

    return {
      normal: BigInt(hourFee),
      fast: BigInt(fastestFee)
    }
  }

  /**
   * Disposes all the vault accounts, erasing their vault keys from memory and closing all internal connections.
   */
  dispose () {
    for (const [i, isExternal] of this._isExternalClient.entries()) {
      if (!isExternal) {
        this._clientList[i].close()
      }
    }

    const accounts = Object.values(this._accounts)

    super.dispose()

    for (const account of accounts) {
      account.dispose()
    }
  }
}
