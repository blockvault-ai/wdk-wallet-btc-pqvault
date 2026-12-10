/**
 * The reasons of the transaction errors that are specific to vaults.
 */
export type VaultErrorReason = string;
export namespace VaultErrorReason {
    let VAULT_ALREADY_SIGNED: string;
    let VAULT_SPENT: string;
    let UNCONFIRMED_DEPOSIT: string;
    let DEPOSIT_MISSING: string;
    let SPEND_NOT_STORED: string;
    let SIGNING_CANCELLED: string;
    let SIGNING_FAILED: string;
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
    constructor(txid: string);
    /**
     * The id of the spend the vault already signed.
     *
     * @type {string}
     */
    txid: string;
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
    constructor(txid: string);
    /**
     * The id of the transaction that spent the vault.
     *
     * @type {string}
     */
    txid: string;
}
import { TransactionError } from '@tetherto/wdk-wallet';
