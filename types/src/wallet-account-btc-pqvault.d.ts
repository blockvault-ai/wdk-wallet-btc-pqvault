/** @implements {IWalletAccount<string>} */
export default class WalletAccountBtcPqvault extends WalletAccountReadOnlyBtcPqvault implements IWalletAccount<string> {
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
    static at(seed: string | Uint8Array, path: string, config: BtcPqvaultWalletConfig): Promise<WalletAccountBtcPqvault>;
    /**
     * Creates a new vault account. Use {@link WalletAccountBtcPqvault.at}.
     *
     * @private
     * @param {Uint8Array} vaultKey - The vault key.
     * @param {string} address - The vault's address.
     * @param {string} path - The vault key's full derivation path.
     * @param {BtcPqvaultWalletConfig} config - The configuration object.
     */
    private constructor();
    /** @private */
    private _vaultKey;
    /** @private */
    private _path;
    /**
     * The derivation path's index of this account.
     *
     * @type {number}
     */
    get index(): number;
    /**
     * The derivation path of this account.
     *
     * @type {string}
     */
    get path(): string;
    /**
     * The account's key pair, or null if the account's signer does not allow
     * retrieving key material. A vault key has no public key, and never leaves
     * the account: it is always null.
     *
     * @type {KeyPair | null}
     */
    get keyPair(): KeyPair | null;
    /**
     * True if the account has been disposed.
     *
     * @type {boolean}
     */
    get disposed(): boolean;
    /**
     * Signs a message.
     *
     * Not supported: a vault has no public key that could sign messages.
     *
     * @param {string} message - The message to sign.
     * @returns {Promise<string>} The message's signature.
     * @throws {UnsupportedOperationError} Always — vaults don't sign messages.
     */
    sign(message: string): Promise<string>;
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
    signTransaction(tx: BtcTransaction, options?: BtcPqvaultSignOptions): Promise<string>;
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
    quoteSendTransaction(tx: BtcTransaction | string): Promise<Omit<TransactionResult, "hash">>;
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
    sendTransaction(tx: BtcTransaction | string, timeoutMs?: number): Promise<TransactionResult>;
    /**
     * Stops a running signature search. The search's signTransaction call
     * rejects with a TransactionError whose reason is SIGNING_CANCELLED.
     *
     * @returns {Promise<boolean>} True if a search was running.
     */
    cancel(): Promise<boolean>;
    /**
     * Transfers a token to another address.
     *
     * Not supported on bitcoin: the blockchain has no tokens to transfer.
     *
     * @param {TransferOptions} options - The transfer's options.
     * @returns {Promise<TransferResult>} The transfer's result.
     * @throws {UnsupportedOperationError} Always — the bitcoin blockchain doesn't support transfers.
     */
    transfer(options: TransferOptions): Promise<TransferResult>;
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
    getTransfers(options?: {
        direction?: "incoming" | "outgoing" | "all";
        limit?: number;
        skip?: number;
    }): Promise<BtcTransfer[]>;
    /**
     * Returns a read-only copy of the account.
     *
     * @returns {Promise<WalletAccountReadOnlyBtcPqvault>} The read-only account.
     */
    toReadOnlyAccount(): Promise<WalletAccountReadOnlyBtcPqvault>;
    /** @private */
    private _readOnlyAccount;
    /** @private */
    private _getVaultKey;
    /** @private */
    private _getStoredSpend;
    /** @private */
    private _checkConfirmations;
    /** @private */
    private _signOnce;
    /** @private */
    private _verifySpend;
}
export type IWalletAccount = import("@tetherto/wdk-wallet").IWalletAccount;
export type KeyPair = import("@tetherto/wdk-wallet").KeyPair;
export type TransactionResult = import("@tetherto/wdk-wallet").TransactionResult;
export type TransferOptions = import("@tetherto/wdk-wallet").TransferOptions;
export type TransferResult = import("@tetherto/wdk-wallet").TransferResult;
export type BtcTransaction = import("@tetherto/wdk-wallet-btc").BtcTransaction;
export type BtcTransfer = import("@tetherto/wdk-wallet-btc").BtcTransfer;
export type PqsbProgress = import("@blockvault-ai/pqsb").PqsbProgress;
export type BtcPqvaultWalletConfig = import("./wallet-account-read-only-btc-pqvault.js").BtcPqvaultWalletConfig;
export type BtcPqvaultSpend = import("./wallet-account-read-only-btc-pqvault.js").BtcPqvaultSpend;
export type BtcPqvaultDeposit = import("./wallet-account-read-only-btc-pqvault.js").BtcPqvaultDeposit;
/**
 * The options of a vault signature.
 */
export type BtcPqvaultSignOptions = {
    /**
     * - Called with the search's progress while the signature is searched for.
     */
    onProgress?: (progress: PqsbProgress) => void;
};
import WalletAccountReadOnlyBtcPqvault from './wallet-account-read-only-btc-pqvault.js';
