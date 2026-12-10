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

import { TransactionError } from '@tetherto/wdk-wallet'

/**
 * The reasons of the transaction errors that are specific to vaults.
 *
 * @readonly
 * @enum {string}
 */
export const VaultErrorReason = {
  /** The vault already signed its one spend, for another payment. */
  VAULT_ALREADY_SIGNED: 'VAULT_ALREADY_SIGNED',
  /** The chain shows a spend of the vault that this module did not sign. */
  VAULT_SPENT: 'VAULT_SPENT',
  /** The deposit the vault spends doesn't have enough confirmations yet. */
  UNCONFIRMED_DEPOSIT: 'UNCONFIRMED_DEPOSIT',
  /** The deposit a stored spend commits to is no longer on the chain. */
  DEPOSIT_MISSING: 'DEPOSIT_MISSING',
  /** The spend store did not keep the signed spend. */
  SPEND_NOT_STORED: 'SPEND_NOT_STORED',
  /** The signature search was cancelled with cancel(). */
  SIGNING_CANCELLED: 'SIGNING_CANCELLED',
  /** The signature search failed. */
  SIGNING_FAILED: 'SIGNING_FAILED'
}

/**
 * A vault whose one spend is already signed for another payment.
 */
export class VaultAlreadySignedError extends TransactionError {
  /**
   * Creates a new vault-already-signed error.
   *
   * @param {string} txid - The id of the spend the vault already signed.
   */
  constructor (txid) {
    super(`This vault already signed its one spend (${txid}). Broadcast that one; a second signature would expose the vault.`, {
      reason: VaultErrorReason.VAULT_ALREADY_SIGNED
    })

    this.name = 'VaultAlreadySignedError'

    /**
     * The id of the spend the vault already signed.
     *
     * @type {string}
     */
    this.txid = txid
  }
}

/**
 * A vault spent on chain by a transaction that this module did not sign.
 */
export class VaultSpentError extends TransactionError {
  /**
   * Creates a new vault-spent error.
   *
   * @param {string} txid - The id of the transaction that spent the vault.
   */
  constructor (txid) {
    super(`This vault was already spent by ${txid}.`, {
      reason: VaultErrorReason.VAULT_SPENT
    })

    this.name = 'VaultSpentError'

    /**
     * The id of the transaction that spent the vault.
     *
     * @type {string}
     */
    this.txid = txid
  }
}
