import { afterAll, beforeAll, describe, expect, test } from '@jest/globals'

import { createNodeClient } from '@blockvault-ai/pqsb/node'

import WDK from '@tetherto/wdk'

import WalletManagerBtcPqvault from '../../index.js'

import { MemorySpendStore } from '../helpers.js'

import { BitcoindClient, BitcoindRegtest } from './helpers.js'

const SEED_PHRASE = 'cook voyage document eight skate token alien guide drink uncle term abuse'

const VAULT_ADDRESS = 'bcrt1q9hwyrwykf0ku0hqjtccuj52chf2gsqnwamaa85yxq2al3xtxk4zsx2ehue'

const BITCOIN_BIN = process.env.BITCOIN_BIN

describe('@blockvault-ai/wdk-wallet-btc-pqvault', () => {
  let node, pqsbClient

  beforeAll(async () => {
    if (!BITCOIN_BIN) return

    node = new BitcoindRegtest(BITCOIN_BIN)
    await node.start()
    pqsbClient = createNodeClient({ cpuWorkers: 2 })

    await node.rpc('createwallet', ['miner'])
    await node.rpc('createwallet', ['watch', true, true])
    await node.rpc('generatetoaddress', [101, await node.rpc('getnewaddress', [], 'miner')])

    const { descriptor } = await node.rpc('getdescriptorinfo', [`addr(${VAULT_ADDRESS})`])
    await node.rpc('importdescriptors', [[{ desc: descriptor, timestamp: 'now' }]], 'watch')
  })

  afterAll(async () => {
    if (!BITCOIN_BIN) return

    pqsbClient.dispose()
    await node.stop()
  })

  const run = BITCOIN_BIN ? test : test.skip

  run('should send the vault spend through WDK and have bitcoind mine it', async () => {
    const wdk = new WDK(SEED_PHRASE).registerWallet('bitcoin-pqvault', WalletManagerBtcPqvault, {
      network: 'regtest',
      level: 64,
      client: new BitcoindClient(node, 'watch'),
      pqsbClient,
      spendStore: new MemorySpendStore()
    })

    const account = await wdk.getAccount('bitcoin-pqvault', 0)
    const miner = await node.rpc('getnewaddress', [], 'miner')
    const payee = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080'

    await node.rpc('sendtoaddress', [VAULT_ADDRESS, 0.001], 'miner')
    await node.rpc('generatetoaddress', [1, miner])

    const { amount } = await account.getMaxSpendable({ feeRate: 2 })
    const { hash, fee } = await account.sendTransaction({ to: payee, value: amount, feeRate: 2 })

    const mempool = await node.rpc('getrawmempool', [true])
    expect(mempool[hash].fees.base * 1e8).toBeCloseTo(Number(fee), 0)

    await node.rpc('generatetoaddress', [1, miner])

    const { finality, confirmations } = await account.getTransaction(hash)
    expect(finality).toBe('confirmed')
    expect(confirmations).toBe(1)
    expect((await account.getVaultStatus()).state).toBe('spent')

    wdk.dispose()
  })
})
