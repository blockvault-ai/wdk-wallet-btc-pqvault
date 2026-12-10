import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals'

import { createNodeClient } from '@blockvault-ai/pqsb/node'

import {
  TransactionError,
  TransactionErrorReason,
  UnsupportedOperationError,
  ValueError,
  VaultErrorReason,
  WalletAccountReadOnlyBtcPqvault
} from '../index.js'

import { DummyBtcClient, MemorySpendStore } from './helpers.js'

const VAULT_ADDRESS = 'bcrt1q9hwyrwykf0ku0hqjtccuj52chf2gsqnwamaa85yxq2al3xtxk4zsx2ehue'

const PAYEE = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080'

describe('WalletAccountReadOnlyBtcPqvault', () => {
  let pqsbClient, client, account

  beforeAll(() => {
    pqsbClient = createNodeClient({ cpuWorkers: 2 })
  })

  afterAll(() => {
    pqsbClient.dispose()
  })

  beforeEach(() => {
    client = new DummyBtcClient()
    account = new WalletAccountReadOnlyBtcPqvault(VAULT_ADDRESS, {
      network: 'regtest',
      level: 64,
      client,
      pqsbClient,
      spendStore: new MemorySpendStore()
    })
  })

  describe('constructor', () => {
    test('should throw if the address is not a regtest address', () => {
      const create = () => new WalletAccountReadOnlyBtcPqvault('bc1qswzp7fsf29gfpvl3z4t300l80kevcnvv5y8ks323ralzztmmy3dqc03uj9', {
        network: 'regtest',
        level: 64,
        client,
        pqsbClient
      })

      expect(create).toThrow(ValueError)
      expect(create).toThrow("'bc1qswzp7fsf29gfpvl3z4t300l80kevcnvv5y8ks323ralzztmmy3dqc03uj9' is not a valid regtest address.")
    })

    test('should throw if the level is a test level on bitcoin', () => {
      expect(() => new WalletAccountReadOnlyBtcPqvault('bc1qswzp7fsf29gfpvl3z4t300l80kevcnvv5y8ks323ralzztmmy3dqc03uj9', {
        network: 'bitcoin',
        level: 64,
        client,
        pqsbClient
      })).toThrow(new ValueError('Level 64 is not supported on bitcoin (supported: 80, 88).'))
    })

    test('should throw if the pqsb client is missing', () => {
      expect(() => new WalletAccountReadOnlyBtcPqvault(VAULT_ADDRESS, { network: 'regtest', level: 64, client }))
        .toThrow(new ValueError('The configuration requires a pqsb client (config.pqsbClient).'))
    })
  })

  describe('getVaultStatus', () => {
    test('should return an empty vault', async () => {
      expect(await account.getVaultStatus()).toEqual({
        address: VAULT_ADDRESS,
        level: 64,
        state: 'empty',
        funding: null,
        extraDeposits: [],
        spentBy: null,
        spentByOther: null,
        signed: null
      })
    })

    test('should return a pending vault while its deposit is unconfirmed', async () => {
      const txid = client.fund(VAULT_ADDRESS, 100_000, { confirmed: false })

      const status = await account.getVaultStatus()

      expect(status.state).toBe('pending')
      expect(status.funding).toEqual({ txid, vout: 0, value: 100_000n, confirmed: false, blockHeight: null })
    })

    test('should spend the deposit of the earliest block and keep the others as extra deposits', async () => {
      const first = client.fund(VAULT_ADDRESS, 100_000)
      const second = client.fund(VAULT_ADDRESS, 500_000)

      const status = await account.getVaultStatus()

      expect(status.state).toBe('sealed')
      expect(status.funding).toEqual({ txid: first, vout: 0, value: 100_000n, confirmed: true, blockHeight: 101 })
      expect(status.extraDeposits).toEqual([{ txid: second, vout: 0, value: 500_000n, confirmed: true, blockHeight: 102 }])
    })
  })

  describe('getBalance', () => {
    test('should return 0 for an empty vault', async () => {
      expect(await account.getBalance()).toBe(0n)
    })

    test('should return 0 while the deposit is unconfirmed', async () => {
      client.fund(VAULT_ADDRESS, 100_000, { confirmed: false })

      expect(await account.getBalance()).toBe(0n)
    })

    test('should return the value of the confirmed deposit', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      expect(await account.getBalance()).toBe(100_000n)
    })
  })

  describe('quoteSendTransaction', () => {
    test('should return the fee of a payment of the whole deposit', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      expect(await account.quoteSendTransaction({ to: PAYEE, value: 97_554n })).toEqual({ fee: 2_446n })
    })

    test('should add a remainder up to the dust limit to the fee', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      expect(await account.quoteSendTransaction({ to: PAYEE, value: 97_400, feeRate: 2 })).toEqual({ fee: 2_600n })
    })

    test('should throw if the vault has no deposit', async () => {
      const promise = account.quoteSendTransaction({ to: PAYEE, value: 50_000n })

      await expect(promise).rejects.toBeInstanceOf(TransactionError)
      await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE, message: 'No unspent outputs available.' })
    })

    test('should throw if the deposit is unconfirmed', async () => {
      client.fund(VAULT_ADDRESS, 100_000, { confirmed: false })

      const promise = account.quoteSendTransaction({ to: PAYEE, value: 50_000n })

      await expect(promise).rejects.toBeInstanceOf(TransactionError)
      await expect(promise).rejects.toMatchObject({ reason: VaultErrorReason.UNCONFIRMED_DEPOSIT, message: 'The vault deposit is not confirmed yet.' })
    })

    test('should throw if the deposit does not cover the amount and its fees', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      const promise = account.quoteSendTransaction({ to: PAYEE, value: 99_000n })

      await expect(promise).rejects.toBeInstanceOf(TransactionError)
      await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE, message: 'Insufficient balance to send the transaction.' })
    })

    test('should throw if the payment leaves an unspendable remainder', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      await expect(account.quoteSendTransaction({ to: PAYEE, value: 90_000n }))
        .rejects.toThrow(new ValueError('The payment leaves 7554 satoshis that the vault could never spend; send getMaxSpendable().amount instead.'))
    })

    test('should throw if the amount does not clear the dust limit', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      await expect(account.quoteSendTransaction({ to: PAYEE, value: 294n }))
        .rejects.toThrow(new ValueError('The amount must be bigger than the dust limit (= 294).'))
    })

    test('should throw if the recipient is the vault itself', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      await expect(account.quoteSendTransaction({ to: VAULT_ADDRESS, value: 97_554n }))
        .rejects.toThrow(new ValueError('A vault cannot pay itself.'))
    })

    test('should throw if the fee rate is above 2,000 sat/vB', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      await expect(account.quoteSendTransaction({ to: PAYEE, value: 50_000n, feeRate: 5000 }))
        .rejects.toThrow(new ValueError('The fee rate must be between 1 and 2000 sat/vB.'))
    })
  })

  describe('getMaxSpendable', () => {
    test('should return the deposit minus the fee for the largest standard output', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      expect(await account.getMaxSpendable()).toEqual({ amount: 97_530n, fee: 2_470n, changeValue: 0n })
    })

    test('should use the given fee rate', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      expect(await account.getMaxSpendable({ feeRate: 3n })).toEqual({ amount: 96_295n, fee: 3_705n, changeValue: 0n })
    })

    test('should return zeros for an empty vault', async () => {
      expect(await account.getMaxSpendable()).toEqual({ amount: 0n, fee: 0n, changeValue: 0n })
    })
  })

  describe('verify', () => {
    test('should throw an unsupported operation error', async () => {
      await expect(account.verify('message', 'signature')).rejects.toThrow(new UnsupportedOperationError('verify(message, signature)'))
    })
  })
})
