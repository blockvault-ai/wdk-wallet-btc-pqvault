export default class WalletAccountReadOnlyBtcPqvault extends WalletAccountReadOnly {
    /**
     * Creates a new read-only vault account.
     *
     * @param {string} address - The vault's address.
     * @param {Omit<BtcPqvaultWalletConfig, 'transactionMaxFee'>} config - The configuration object.
     * @throws {ValueError} If the configuration is not valid, or the address is not a valid address of the network.
     */
    constructor(address: string, config: Omit<BtcPqvaultWalletConfig, "transactionMaxFee">);
    /**
     * The network settings of the vault.
     *
     * @protected
     * @type {BtcPqvaultSettings}
     */
    protected _settings: BtcPqvaultSettings;
    /**
     * The pqsb client that searches for the vault's signature.
     *
     * @protected
     * @type {PqsbClient}
     */
    protected _pqsb: PqsbClient;
    /**
     * Where the vault's signed spend is kept, or undefined if none is configured.
     *
     * @protected
     * @type {BtcPqvaultSpendStore | undefined}
     */
    protected _spendStore: BtcPqvaultSpendStore | undefined;
    /**
     * A list of all the bitcoin clients.
     *
     * @protected
     * @type {IBtcClient[]}
     */
    protected _clientList: IBtcClient[];
    /**
     * A client to interact with the bitcoin network.
     *
     * @protected
     * @type {IBtcClient}
     */
    protected _client: IBtcClient;
    /**
     * A list that maps each client to a flag that is true only if the client was externally provided.
     *
     * @protected
     * @type {boolean[]}
     */
    protected _isExternalClient: boolean[];
    /**
     * Returns a transaction's receipt.
     *
     * @deprecated Use {@link getTransaction} instead, which returns a normalized, finality-based receipt. The raw bitcoinjs transaction remains available on its `transaction` property.
     * @param {string} hash - The transaction's hash.
     * @returns {Promise<BtcTransactionReceipt | null>} The receipt, or null if the transaction has not been included in a block yet.
     * @throws {ValueError} If the hash is not a valid transaction hash.
     */
    getTransactionReceipt(hash: string): Promise<BtcTransactionReceipt | null>;
    /**
     * Returns a normalized, finality-based receipt for a transaction of the vault's history.
     *
     * @param {string} hash - The transaction's hash.
     * @returns {Promise<TransactionReceipt & BtcTransactionDetails>} The normalized receipt.
     * @throws {ValueError} If the hash is not a valid transaction hash.
     * @throws {NoSuchElementError} If no transaction has been found for the given hash.
     * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
     */
    getTransaction(hash: string): Promise<TransactionReceipt & BtcTransactionDetails>;
    /**
     * Closes any internal connection with the server.
     */
    dispose(): void;
    /**
     * Ensures the client is connected.
     *
     * @protected
     * @returns {Promise<void>} Resolves once the client is connected.
     */
    protected _ensureConnected(): Promise<void>;
    /**
     * Returns the vault's status: its state, the deposit it spends and its stored spend.
     *
     * @returns {Promise<BtcPqvaultStatus>} The vault's status.
     * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
     */
    getVaultStatus(): Promise<BtcPqvaultStatus>;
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
    quoteSendTransaction({ to, value, feeRate, confirmationTarget }: BtcTransaction): Promise<Omit<TransactionResult, "hash">>;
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
    getMaxSpendable(opts?: {
        feeRate?: number | bigint;
    }): Promise<BtcMaxSpendableResult>;
    /**
     * Reads the vault's history from the client and works out its status.
     *
     * @protected
     * @returns {Promise<BtcPqvaultInspection>} The vault's status and transactions.
     * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
     */
    protected _inspect(): Promise<BtcPqvaultInspection>;
    /**
     * Fetches and parses a transaction of the vault's history.
     *
     * @protected
     * @param {string} txid - The transaction's id.
     * @param {number} height - The height the client reports (0 or negative while unconfirmed).
     * @returns {Promise<BtcPqvaultChainTx>} The parsed transaction.
     * @throws {ProviderError} If the client returns a transaction that doesn't match its id.
     */
    protected _fetchChainTx(txid: string, height: number): Promise<BtcPqvaultChainTx>;
    /**
     * Returns the deposit a new spend of the vault would commit to.
     *
     * @protected
     * @param {BtcPqvaultStatus} status - The vault's status.
     * @returns {BtcPqvaultDeposit} The deposit.
     * @throws {TransactionError} If the vault has no confirmed deposit, or is already signed or spent.
     */
    protected _spendableFunding(status: BtcPqvaultStatus): BtcPqvaultDeposit;
    /**
     * Returns the fee rate of a spend.
     *
     * @protected
     * @param {number | bigint | undefined} feeRate - The fee rate (in sat/vB), or undefined to estimate it via the client.
     * @param {number} confirmationTarget - The confirmation target (in blocks) of the estimation.
     * @returns {Promise<number>} The fee rate (in sat/vB).
     * @throws {ValueError} If the fee rate is not between 1 and 2,000 sat/vB.
     */
    protected _getFeeRate(feeRate: number | bigint | undefined, confirmationTarget: number): Promise<number>;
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
    protected _planVaultSpend({ to, value, feeRate, confirmationTarget }: BtcTransaction, funding: BtcPqvaultDeposit): Promise<BtcPqvaultSpendPlan>;
    /**
     * Returns the output script of a payment's recipient.
     *
     * @protected
     * @param {string} to - The recipient's address.
     * @returns {Uint8Array} The output script.
     * @throws {ValueError} If the address is not valid, or is the vault's own address.
     */
    protected _scriptFor(to: string): Uint8Array;
    /**
     * Converts an amount to satoshis.
     *
     * @protected
     * @param {number | bigint} value - The amount (in satoshis).
     * @returns {bigint} The amount.
     * @throws {ValueError} If the amount is not a whole, non-negative number of satoshis.
     */
    protected _toAmount(value: number | bigint): bigint;
}
export type Network = import("bitcoinjs-lib").Network;
export type PqsbClient = import("@blockvault-ai/pqsb").PqsbClient;
export type PqsbOutput = import("@blockvault-ai/pqsb").PqsbOutput;
export type PqsbBackend = import("@blockvault-ai/pqsb").PqsbBackend;
export type TransactionResult = import("@tetherto/wdk-wallet").TransactionResult;
export type TransferOptions = import("@tetherto/wdk-wallet").TransferOptions;
export type TransferResult = import("@tetherto/wdk-wallet").TransferResult;
export type TransactionReceipt = import("@tetherto/wdk-wallet").TransactionReceipt;
export type BtcWalletConfig = import("@tetherto/wdk-wallet-btc").BtcWalletConfig;
export type BtcTransaction = import("@tetherto/wdk-wallet-btc").BtcTransaction;
export type BtcTransactionDetails = import("@tetherto/wdk-wallet-btc").BtcTransactionDetails;
export type BtcTransactionReceipt = import("@tetherto/wdk-wallet-btc").BtcTransactionReceipt;
export type BtcMaxSpendableResult = import("@tetherto/wdk-wallet-btc").BtcMaxSpendableResult;
export type IBtcClient = import("@tetherto/wdk-wallet-btc").IBtcClient;
/**
 * A bitcoin client, or the descriptor of one (see the wdk-wallet-btc module).
 */
export type BtcClientOption = Exclude<NonNullable<BtcWalletConfig["client"]>, unknown[]>;
/**
 * The security level of a vault, in bits. 64 and 72 are for test networks only.
 */
export type BtcPqvaultLevel = 64 | 72 | 80 | 88;
/**
 * The name of a bitcoin network.
 */
export type BtcPqvaultNetwork = "bitcoin" | "regtest" | "testnet";
/**
 * The one signed spend of a vault, as kept by the spend store.
 */
export type BtcPqvaultSpend = {
    /**
     * - The vault's address.
     */
    address: string;
    /**
     * - The vault key's derivation path.
     */
    path: string;
    /**
     * - The vault's security level.
     */
    level: BtcPqvaultLevel;
    /**
     * - The vault's network.
     */
    network: BtcPqvaultNetwork;
    /**
     * - The spend's transaction id.
     */
    txid: string;
    /**
     * - The signed raw transaction, hex-encoded.
     */
    hex: string;
    /**
     * - The spend's fee (in satoshis).
     */
    fee: bigint;
    /**
     * - The spend's virtual size (in vbytes).
     */
    vsize: number;
    /**
     * - The payment's recipient.
     */
    to: string;
    /**
     * - The payment's amount (in satoshis).
     */
    value: bigint;
    /**
     * - The id of the deposit transaction the spend commits to.
     */
    fundingTxid: string;
    /**
     * - The index of the deposit output the spend commits to.
     */
    fundingVout: number;
    /**
     * - The value of the deposit (in satoshis).
     */
    fundingValue: bigint;
    /**
     * - The number of candidates the signature search tried.
     */
    tries: bigint;
    /**
     * - The backend that found the signature ('webgpu' or 'wasm').
     */
    backend: PqsbBackend;
    /**
     * - The time the spend was signed, in milliseconds since the epoch.
     */
    signedAt: number;
};
/**
 * Where signed spends are kept. A vault must never be signed twice, so `put`
 * must be durable before it resolves and `get` must find every spend `put`
 * kept, across restarts and devices. `put` keeps the first spend of an
 * address and ignores any later one.
 */
export type BtcPqvaultSpendStore = {
    /**
     * - Returns the spend kept for the vault address, or null if there is none.
     */
    get: (address: string) => Promise<BtcPqvaultSpend | null>;
    /**
     * - Keeps the spend, unless the store already holds one for its address.
     */
    put: (spend: BtcPqvaultSpend) => Promise<void>;
};
/**
 * A deposit to a vault.
 */
export type BtcPqvaultDeposit = {
    /**
     * - The id of the deposit transaction.
     */
    txid: string;
    /**
     * - The index of the output that pays the vault.
     */
    vout: number;
    /**
     * - The value of the output (in satoshis).
     */
    value: bigint;
    /**
     * - True if the deposit transaction is in a block.
     */
    confirmed: boolean;
    /**
     * - The height of the including block, or null while unconfirmed.
     */
    blockHeight: number | null;
};
/**
 * The state of a vault:
 *   - 'empty': nothing received;
 *   - 'pending': the deposit it will spend is unconfirmed;
 *   - 'sealed': funded and confirmed, ready to spend;
 *   - 'signed': the spend is signed and stored, but not on the chain;
 *   - 'broadcast': the spend is in the mempool;
 *   - 'spent': the spend is in a block.
 */
export type BtcPqvaultState = "empty" | "pending" | "sealed" | "signed" | "broadcast" | "spent";
/**
 * The status of a vault.
 */
export type BtcPqvaultStatus = {
    /**
     * - The vault's address.
     */
    address: string;
    /**
     * - The vault's security level.
     */
    level: BtcPqvaultLevel;
    /**
     * - The vault's state.
     */
    state: BtcPqvaultState;
    /**
     * - The deposit the vault spends, or null if it has none.
     */
    funding: BtcPqvaultDeposit | null;
    /**
     * - Any other deposit: a vault spends one deposit only, so these stay locked.
     */
    extraDeposits: BtcPqvaultDeposit[];
    /**
     * - The id of the transaction that spends the vault on the chain, or null.
     */
    spentBy: string | null;
    /**
     * - The id of a spend on the chain that is not the stored spend, or null.
     */
    spentByOther: string | null;
    /**
     * - The stored spend, or null if the vault has none.
     */
    signed: BtcPqvaultSpend | null;
};
/**
 * The configuration of a vault wallet: the bitcoin wallet configuration
 * (client, network, retries, transactionMaxFee) plus the vault options.
 */
export type BtcPqvaultWalletConfig = Omit<BtcWalletConfig, "bip"> & BtcPqvaultOptions;
/**
 * The vault options of a vault wallet configuration.
 */
export type BtcPqvaultOptions = {
    /**
     * - The pqsb client that creates vaults and searches for their signatures. The caller owns it: the module never disposes it.
     */
    pqsbClient: PqsbClient;
    /**
     * - The vaults' security level (default: 80).
     */
    level?: BtcPqvaultLevel;
    /**
     * - Where signed spends are kept; required to sign.
     */
    spendStore?: BtcPqvaultSpendStore;
};
/**
 * The network settings of a vault wallet configuration.
 */
export type BtcPqvaultSettings = {
    /**
     * - The network's name.
     */
    network: BtcPqvaultNetwork;
    /**
     * - The bitcoinjs network.
     */
    bitcoinNetwork: Network;
    /**
     * - The pqsb network's name.
     */
    pqsbNetwork: "mainnet" | "testnet" | "regtest";
    /**
     * - The vaults' security level.
     */
    level: BtcPqvaultLevel;
    /**
     * - The coin type of the vault key path (0 on bitcoin, 1 on test networks).
     */
    coin: number;
    /**
     * - The confirmations a deposit needs before the vault signs.
     */
    minConfirmations: number;
};
/**
 * The bitcoin clients of a configuration.
 */
export type BtcPqvaultClients = {
    /**
     * - The client to use: the only client, or a failover provider over the list.
     */
    client: IBtcClient;
    /**
     * - Every client of the configuration.
     */
    clientList: IBtcClient[];
    /**
     * - For each client, true if it was passed in by the caller (the caller closes it).
     */
    isExternal: boolean[];
};
/**
 * A spend of a vault, planned before it is signed.
 */
export type BtcPqvaultSpendPlan = {
    /**
     * - The deposit the spend commits to.
     */
    funding: BtcPqvaultDeposit;
    /**
     * - The payment output.
     */
    payment: PqsbOutput;
    /**
     * - The spend's fee (in satoshis).
     */
    fee: bigint;
    /**
     * - The fee rate (in sat/vB).
     */
    feeRate: number;
};
/**
 * A chain transaction of the vault's history, parsed.
 */
export type BtcPqvaultChainTx = {
    /**
     * - The transaction's id.
     */
    txid: string;
    /**
     * - The raw transaction, hex-encoded.
     */
    hex: string;
    /**
     * - The bitcoinjs transaction.
     */
    transaction: Transaction;
    /**
     * - The height of the including block, or null while unconfirmed.
     */
    height: number | null;
};
/**
 * What the chain shows of a vault.
 */
export type BtcPqvaultInspection = {
    /**
     * - The vault's status.
     */
    status: BtcPqvaultStatus;
    /**
     * - The vault's transactions, by txid.
     */
    transactions: Map<string, BtcPqvaultChainTx>;
};
import { WalletAccountReadOnly } from '@tetherto/wdk-wallet';
import { Transaction } from 'bitcoinjs-lib';
