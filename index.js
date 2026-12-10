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

/** @typedef {import('@tetherto/wdk-wallet').FeeRates} FeeRates */
/** @typedef {import('@tetherto/wdk-wallet').KeyPair} KeyPair */
/** @typedef {import('@tetherto/wdk-wallet').TransactionResult} TransactionResult */
/** @typedef {import('@tetherto/wdk-wallet').TransferOptions} TransferOptions */
/** @typedef {import('@tetherto/wdk-wallet').TransferResult} TransferResult */
/** @typedef {import('@tetherto/wdk-wallet').Finality} Finality */
/** @typedef {import('@tetherto/wdk-wallet').TransactionReceipt} TransactionReceipt */
/** @typedef {import('@tetherto/wdk-wallet').WaitForTransactionTarget} WaitForTransactionTarget */
/** @typedef {import('@tetherto/wdk-wallet').WaitForTransactionOptions} WaitForTransactionOptions */

/** @typedef {import('@tetherto/wdk-wallet-btc').BtcTransaction} BtcTransaction */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcTransactionDetails} BtcTransactionDetails */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcMaxSpendableResult} BtcMaxSpendableResult */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcTransfer} BtcTransfer */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcClientConfig} BtcClientConfig */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcBalance} BtcBalance */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcUtxo} BtcUtxo */
/** @typedef {import('@tetherto/wdk-wallet-btc').BtcHistoryItem} BtcHistoryItem */
/** @typedef {import('@tetherto/wdk-wallet-btc').MempoolElectrumConfig} MempoolElectrumConfig */

/** @typedef {import('./src/wallet-account-read-only-btc-pqvault.js').BtcPqvaultWalletConfig} BtcPqvaultWalletConfig */
/** @typedef {import('./src/wallet-account-read-only-btc-pqvault.js').BtcPqvaultOptions} BtcPqvaultOptions */
/** @typedef {import('./src/wallet-account-read-only-btc-pqvault.js').BtcPqvaultLevel} BtcPqvaultLevel */
/** @typedef {import('./src/wallet-account-read-only-btc-pqvault.js').BtcPqvaultNetwork} BtcPqvaultNetwork */
/** @typedef {import('./src/wallet-account-read-only-btc-pqvault.js').BtcPqvaultSpend} BtcPqvaultSpend */
/** @typedef {import('./src/wallet-account-read-only-btc-pqvault.js').BtcPqvaultSpendStore} BtcPqvaultSpendStore */
/** @typedef {import('./src/wallet-account-read-only-btc-pqvault.js').BtcPqvaultDeposit} BtcPqvaultDeposit */
/** @typedef {import('./src/wallet-account-read-only-btc-pqvault.js').BtcPqvaultState} BtcPqvaultState */
/** @typedef {import('./src/wallet-account-read-only-btc-pqvault.js').BtcPqvaultStatus} BtcPqvaultStatus */
/** @typedef {import('./src/wallet-account-btc-pqvault.js').BtcPqvaultSignOptions} BtcPqvaultSignOptions */

export { default } from './src/wallet-manager-btc-pqvault.js'

export { default as WalletAccountReadOnlyBtcPqvault } from './src/wallet-account-read-only-btc-pqvault.js'

export { default as WalletAccountBtcPqvault } from './src/wallet-account-btc-pqvault.js'

export { VaultAlreadySignedError, VaultErrorReason, VaultSpentError } from './src/errors.js'

export {
  DisposalError,
  InvalidSignerError,
  MaximumFeeExceededError,
  NoSuchElementError,
  ProviderError,
  ProviderErrorReason,
  TimeoutError,
  TransactionError,
  TransactionErrorReason,
  UnsupportedOperationError,
  ValueError
} from '@tetherto/wdk-wallet'

export { IBtcClient, BlockbookClient, MempoolElectrumClient, ElectrumTcp, ElectrumSsl, ElectrumTls, ElectrumWs } from '@tetherto/wdk-wallet-btc'
