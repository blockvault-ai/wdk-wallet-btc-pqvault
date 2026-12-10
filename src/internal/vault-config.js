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

import { ValueError } from '@tetherto/wdk-wallet'

import { BlockbookClient, ElectrumSsl, ElectrumTcp, ElectrumTls, ElectrumWs } from '@tetherto/wdk-wallet-btc'

import FailoverProvider from '@tetherto/wdk-failover-provider'

import { networks } from 'bitcoinjs-lib'

/** @typedef {import('@tetherto/wdk-wallet-btc').IBtcClient} IBtcClient */

/** @typedef {import('../wallet-account-read-only-btc-pqvault.js').BtcClientOption} BtcClientOption */
/** @typedef {import('../wallet-account-read-only-btc-pqvault.js').BtcPqvaultClients} BtcPqvaultClients */
/** @typedef {import('../wallet-account-read-only-btc-pqvault.js').BtcPqvaultNetwork} BtcPqvaultNetwork */
/** @typedef {import('../wallet-account-read-only-btc-pqvault.js').BtcPqvaultSettings} BtcPqvaultSettings */
/** @typedef {import('../wallet-account-read-only-btc-pqvault.js').BtcPqvaultWalletConfig} BtcPqvaultWalletConfig */

const DEFAULT_CLIENT = { type: 'electrum', clientConfig: { host: 'electrum.blockstream.info', port: 50_001 } }

const NETWORKS = {
  bitcoin: networks.bitcoin,
  testnet: networks.testnet,
  regtest: networks.regtest
}

const PQSB_NETWORKS = {
  bitcoin: 'mainnet',
  testnet: 'testnet',
  regtest: 'regtest'
}

const MAINNET_LEVELS = [80, 88]

const TEST_LEVELS = [64, 72, 80, 88]

const MAINNET_MIN_CONFIRMATIONS = 3

/**
 * Creates a bitcoin client from a descriptor, or returns the client as-is if already instantiated.
 *
 * @param {BtcClientOption} client - The bitcoin client or client descriptor.
 * @param {BtcPqvaultNetwork} network - The network's name.
 * @returns {IBtcClient} The bitcoin client.
 * @throws {ValueError} If the descriptor's type is not supported.
 */
function createClient (client, network) {
  if (typeof client.connect === 'function') {
    return client
  }

  const { type, clientConfig } = client

  switch (type) {
    case 'blockbook-http':
      return new BlockbookClient(clientConfig)
    case 'electrum-ws':
      return new ElectrumWs({ ...clientConfig, network })
    case 'electrum': {
      const transportConfig = { ...clientConfig, network }

      switch (clientConfig.protocol) {
        case 'tls':
          return new ElectrumTls(transportConfig)
        case 'ssl':
          return new ElectrumSsl(transportConfig)
        default:
          return new ElectrumTcp(transportConfig)
      }
    }
  }

  throw new ValueError(`Unsupported client type: '${type}' (supported: 'electrum', 'electrum-ws', 'blockbook-http').`)
}

/**
 * Creates the bitcoin clients of a configuration: one client, or a failover provider over a list of them.
 *
 * @internal
 * @param {Pick<BtcPqvaultWalletConfig, 'client' | 'retries'>} config - The configuration object.
 * @param {BtcPqvaultNetwork} network - The network's name.
 * @returns {BtcPqvaultClients} The clients.
 * @throws {ValueError} If a client descriptor's type is not supported.
 */
export function createClients (config, network) {
  const clientOptions = config.client ? [config.client].flat() : [DEFAULT_CLIENT]
  const clientList = clientOptions.map(client => createClient(client, network))

  let client = clientList[0]

  if (clientList.length > 1) {
    const failoverProvider = new FailoverProvider({ retries: config.retries })

    for (const entry of clientList) {
      failoverProvider.addProvider(entry)
    }

    client = failoverProvider.initialize()
  }

  const isExternal = clientOptions.map(option => typeof option.connect === 'function')

  return { client, clientList, isExternal }
}

/**
 * Returns the network settings of a vault wallet configuration.
 *
 * @internal
 * @param {Omit<BtcPqvaultWalletConfig, 'transactionMaxFee'>} config - The configuration object.
 * @returns {BtcPqvaultSettings} The network settings.
 * @throws {ValueError} If the network, the level or the pqsb client is not valid.
 */
export function resolveVaultSettings (config) {
  const network = config.network ?? 'bitcoin'

  if (!Object.hasOwn(NETWORKS, network)) {
    throw new ValueError(`Unknown network: '${network}'.`)
  }

  const level = config.level ?? 80
  const levels = network === 'bitcoin' ? MAINNET_LEVELS : TEST_LEVELS

  if (!levels.includes(level)) {
    throw new ValueError(`Level ${level} is not supported on ${network} (supported: ${levels.join(', ')}).`)
  }

  if (!config.pqsbClient) {
    throw new ValueError('The configuration requires a pqsb client (config.pqsbClient).')
  }

  return {
    network,
    bitcoinNetwork: NETWORKS[network],
    pqsbNetwork: PQSB_NETWORKS[network],
    level,
    coin: network === 'bitcoin' ? 0 : 1,
    minConfirmations: network === 'bitcoin' ? MAINNET_MIN_CONFIRMATIONS : 1
  }
}
