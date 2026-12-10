export default class WalletManagerBtcPqvault extends WalletManager<import("@tetherto/wdk-wallet").ISigner> {
    /**
     * Creates a new wallet manager of post-quantum vaults for the bitcoin blockchain.
     *
     * @param {string | Uint8Array} seed - A [BIP-39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) mnemonic seed phrase, or a raw BIP-32 master seed (16-64 bytes).
     * @param {BtcPqvaultWalletConfig} config - The configuration object.
     * @throws {ValueError} If the seed phrase or the configuration is not valid.
     * @throws {InvalidSignerError} If a signer is given instead of a seed: vault keys are derived from the seed.
     */
    constructor(seed: string | Uint8Array, config: BtcPqvaultWalletConfig);
    /**
     * A list of all the bitcoin clients.
     *
     * @protected
     * @type {IBtcClient[]}
     */
    protected _clientList: IBtcClient[];
    /**
     * A client to interact with the bitcoin network, shared by the vaults.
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
    /** @private */
    private _openings;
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
    getAccount(index?: number): Promise<WalletAccountBtcPqvault>;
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
    getAccountByPath(path: string): Promise<WalletAccountBtcPqvault>;
}
export type FeeRates = import("@tetherto/wdk-wallet").FeeRates;
export type IBtcClient = import("@tetherto/wdk-wallet-btc").IBtcClient;
export type BtcPqvaultWalletConfig = import("./wallet-account-read-only-btc-pqvault.js").BtcPqvaultWalletConfig;
import WalletManager from '@tetherto/wdk-wallet';
import WalletAccountBtcPqvault from './wallet-account-btc-pqvault.js';
