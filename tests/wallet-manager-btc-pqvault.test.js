import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from '@jest/globals'

import { createNodeClient } from '@blockvault-ai/pqsb/node'

import WalletManagerBtcPqvault, { DisposalError, ValueError, WalletAccountBtcPqvault } from '../index.js'

import { DummyBtcClient, MemorySpendStore } from './helpers.js'

const SEED_PHRASE = 'cook voyage document eight skate token alien guide drink uncle term abuse'

describe('WalletManagerBtcPqvault', () => {
  let pqsbClient, client, wallet

  beforeAll(() => {
    pqsbClient = createNodeClient({ cpuWorkers: 2 })
  })

  afterAll(() => {
    pqsbClient.dispose()
  })

  beforeEach(() => {
    client = new DummyBtcClient()
    wallet = new WalletManagerBtcPqvault(SEED_PHRASE, { network: 'regtest', level: 64, client, pqsbClient, spendStore: new MemorySpendStore() })
  })

  afterEach(() => {
    wallet.dispose()
  })

  describe('constructor', () => {
    test('should throw if the pqsb client is missing', () => {
      expect(() => new WalletManagerBtcPqvault(SEED_PHRASE, { network: 'regtest', level: 64, client }))
        .toThrow(new ValueError('The configuration requires a pqsb client (config.pqsbClient).'))
    })

    test('should throw if the level is not supported', () => {
      expect(() => new WalletManagerBtcPqvault(SEED_PHRASE, { network: 'bitcoin', level: 72, client, pqsbClient }))
        .toThrow(new ValueError('Level 72 is not supported on bitcoin (supported: 80, 88).'))
    })
  })

  describe('getAccount', () => {
    test('should return the vault at index 0 by default', async () => {
      const account = await wallet.getAccount()

      expect(account).toBeInstanceOf(WalletAccountBtcPqvault)
      expect(account.path).toBe("m/9393'/1'/0'")
      expect(await account.getAddress()).toBe('bcrt1q9hwyrwykf0ku0hqjtccuj52chf2gsqnwamaa85yxq2al3xtxk4zsx2ehue')
    })

    test('should return the vault at the given index', async () => {
      const account = await wallet.getAccount(1)

      expect(account.path).toBe("m/9393'/1'/1'")
      expect(await account.getAddress()).toBe('bcrt1q8hz9tpxf8ahcruum835h3x9re0d27urmqz36nl5tqh3y279zm8uq87kh8s')
    })

    test('should derive the mainnet vault key at m/9393\'/0\'/index\'', async () => {
      const mainnet = new WalletManagerBtcPqvault(SEED_PHRASE, { network: 'bitcoin', level: 80, client, pqsbClient })

      const account = await mainnet.getAccount(0)

      expect(account.path).toBe("m/9393'/0'/0'")
      expect(await account.getAddress()).toBe('bc1qswzp7fsf29gfpvl3z4t300l80kevcnvv5y8ks323ralzztmmy3dqc03uj9')

      mainnet.dispose()
    })

    test('should return the same account for concurrent calls', async () => {
      const [a, b] = await Promise.all([wallet.getAccount(2), wallet.getAccount(2)])

      expect(a).toBe(b)
    })

    test('should throw if the wallet manager has been disposed', async () => {
      wallet.dispose()

      await expect(wallet.getAccount(0)).rejects.toThrow(new DisposalError('The wallet manager has been disposed.'))
    })
  })

  describe('getAccountByPath', () => {
    test('should return the vault with the given path', async () => {
      const account = await wallet.getAccountByPath("1'")

      expect(account.path).toBe("m/9393'/1'/1'")
      expect(account.index).toBe(1)
    })

    test('should throw if the path is not a hardened index', async () => {
      await expect(wallet.getAccountByPath("0'/0/0"))
        .rejects.toThrow(new ValueError('Invalid vault path: \'0\'/0/0\' (expected a hardened index, e.g. "0\'").'))
    })
  })

  describe('dispose', () => {
    test('should erase the vault keys of every account', async () => {
      const account = await wallet.getAccount(0)

      wallet.dispose()

      expect(account.disposed).toBe(true)
    })
  })
})
