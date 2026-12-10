import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from '@jest/globals'

import { createNodeClient } from '@blockvault-ai/pqsb/node'

import { Transaction } from 'bitcoinjs-lib'

import {
  DisposalError,
  MaximumFeeExceededError,
  TransactionError,
  UnsupportedOperationError,
  ValueError,
  VaultAlreadySignedError,
  VaultErrorReason,
  VaultSpentError,
  WalletAccountBtcPqvault,
  WalletAccountReadOnlyBtcPqvault
} from '../index.js'

import { DummyBtcClient, MemorySpendStore } from './helpers.js'

const SEED_PHRASE = 'cook voyage document eight skate token alien guide drink uncle term abuse'

const VAULT_ADDRESS = 'bcrt1q9hwyrwykf0ku0hqjtccuj52chf2gsqnwamaa85yxq2al3xtxk4zsx2ehue'

const PAYEE = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080'

const TRANSACTION = { to: PAYEE, value: 97_554n }

function payments (hex) {
  const transaction = Transaction.fromHex(hex)

  return {
    txid: transaction.getId(),
    outputs: transaction.outs.map(({ value }) => value)
  }
}

describe('WalletAccountBtcPqvault', () => {
  let pqsbClient, client, spendStore, account

  beforeAll(() => {
    pqsbClient = createNodeClient({ cpuWorkers: 2 })
  })

  afterAll(() => {
    pqsbClient.dispose()
  })

  beforeEach(async () => {
    client = new DummyBtcClient()
    spendStore = new MemorySpendStore()
    account = await WalletAccountBtcPqvault.at(SEED_PHRASE, "0'", { network: 'regtest', level: 64, client, pqsbClient, spendStore })
  })

  afterEach(() => {
    account.dispose()
  })

  describe('at', () => {
    test('should return the vault at the given path', async () => {
      expect(await account.getAddress()).toBe(VAULT_ADDRESS)
      expect(account.path).toBe("m/9393'/1'/0'")
      expect(account.index).toBe(0)
      expect(account.keyPair).toBe(null)
    })

    test('should throw if the path is not a hardened index', async () => {
      await expect(WalletAccountBtcPqvault.at(SEED_PHRASE, "0'/0/0", { network: 'regtest', level: 64, client, pqsbClient }))
        .rejects.toThrow(new ValueError('Invalid vault path: \'0\'/0/0\' (expected a hardened index, e.g. "0\'").'))
    })

    test('should throw if the seed phrase is invalid', async () => {
      await expect(WalletAccountBtcPqvault.at('not a seed phrase', "0'", { network: 'regtest', level: 64, client, pqsbClient }))
        .rejects.toThrow(new ValueError('The seed phrase is invalid.'))
    })
  })

  describe('signTransaction', () => {
    test('should sign the payment and keep the spend in the spend store', async () => {
      const txid = client.fund(VAULT_ADDRESS, 100_000)

      const hex = await account.signTransaction(TRANSACTION)

      const transaction = Transaction.fromHex(hex)
      const spend = await spendStore.get(VAULT_ADDRESS)

      expect(payments(hex).outputs).toEqual([97_554n, 0n])
      expect(Buffer.from(transaction.ins[0].hash).reverse().toString('hex')).toBe(txid)
      expect(spend).toEqual({
        address: VAULT_ADDRESS,
        path: "m/9393'/1'/0'",
        level: 64,
        network: 'regtest',
        txid: transaction.getId(),
        hex,
        fee: 2_446n,
        vsize: transaction.virtualSize(),
        to: PAYEE,
        value: 97_554n,
        fundingTxid: txid,
        fundingVout: 0,
        fundingValue: 100_000n,
        tries: spend.tries,
        backend: 'wasm',
        signedAt: spend.signedAt
      })
    })

    test('should return the stored spend when the same payment is signed again', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      const hex = await account.signTransaction(TRANSACTION)

      expect(await account.signTransaction(TRANSACTION)).toBe(hex)
    })

    test('should throw if the vault already signed another payment', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      const hex = await account.signTransaction(TRANSACTION)
      const promise = account.signTransaction({ to: PAYEE, value: 97_400n })

      await expect(promise).rejects.toBeInstanceOf(VaultAlreadySignedError)
      await expect(promise).rejects.toMatchObject({
        reason: VaultErrorReason.VAULT_ALREADY_SIGNED,
        txid: payments(hex).txid,
        message: `This vault already signed its one spend (${payments(hex).txid}). Broadcast that one; a second signature would expose the vault.`
      })
    })

    test('should sign one spend only when two payments race', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      const results = await Promise.allSettled([
        account.signTransaction(TRANSACTION),
        account.signTransaction({ to: PAYEE, value: 97_400n })
      ])

      expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected'])
      expect(results[1].reason).toBeInstanceOf(VaultAlreadySignedError)
    })

    test('should throw if no spend store is configured', async () => {
      const unstored = await WalletAccountBtcPqvault.at(SEED_PHRASE, "0'", { network: 'regtest', level: 64, client, pqsbClient })

      await expect(unstored.signTransaction(TRANSACTION))
        .rejects.toThrow(new ValueError('Signing requires a spend store (config.spendStore): a lost spend could sign the vault twice.'))

      unstored.dispose()
    })

    test('should throw if the deposit is unconfirmed', async () => {
      client.fund(VAULT_ADDRESS, 100_000, { confirmed: false })

      const promise = account.signTransaction(TRANSACTION)

      await expect(promise).rejects.toBeInstanceOf(TransactionError)
      await expect(promise).rejects.toMatchObject({ reason: VaultErrorReason.UNCONFIRMED_DEPOSIT, message: 'The vault deposit is not confirmed yet.' })
      expect(await spendStore.get(VAULT_ADDRESS)).toBe(null)
    })

    test('should throw if the fee exceeds the transaction max fee', async () => {
      const capped = await WalletAccountBtcPqvault.at(SEED_PHRASE, "0'", {
        network: 'regtest',
        level: 64,
        client,
        pqsbClient,
        spendStore,
        transactionMaxFee: 1000
      })
      client.fund(VAULT_ADDRESS, 100_000)

      await expect(capped.signTransaction(TRANSACTION))
        .rejects.toThrow(new MaximumFeeExceededError('Exceeded maximum fee cost for transaction operation.'))
      expect(await spendStore.get(VAULT_ADDRESS)).toBe(null)

      capped.dispose()
    })

    test('should throw if the account has been disposed', async () => {
      account.dispose()

      await expect(account.signTransaction(TRANSACTION)).rejects.toThrow(new DisposalError('The wallet account has been disposed.'))
    })
  })

  describe('quoteSendTransaction', () => {
    test('should return the fee of the stored spend from its hex', async () => {
      client.fund(VAULT_ADDRESS, 100_000)
      const hex = await account.signTransaction(TRANSACTION)

      expect(await account.quoteSendTransaction(hex)).toEqual({ fee: 2_446n })
    })

    test('should throw if the hex is not the stored spend', async () => {
      await expect(account.quoteSendTransaction('00'))
        .rejects.toThrow(new ValueError('Only the spend kept by the spend store can be quoted or broadcast.'))
    })
  })

  describe('sendTransaction', () => {
    test('should sign and broadcast the payment', async () => {
      client.fund(VAULT_ADDRESS, 100_000)

      const { hash, fee } = await account.sendTransaction(TRANSACTION)

      const [hex] = client.broadcasts

      expect(client.broadcasts.length).toBe(1)
      expect(hash).toBe(payments(hex).txid)
      expect(fee).toBe(2_446n)
      expect((await spendStore.get(VAULT_ADDRESS)).hex).toBe(hex)
    })

    test('should broadcast the stored spend from its hex', async () => {
      client.fund(VAULT_ADDRESS, 100_000)
      const hex = await account.signTransaction(TRANSACTION)

      const { hash, fee } = await account.sendTransaction(hex)

      expect(client.broadcasts).toEqual([hex])
      expect(hash).toBe(payments(hex).txid)
      expect(fee).toBe(2_446n)
    })

    test('should not broadcast again a spend the chain already shows', async () => {
      client.fund(VAULT_ADDRESS, 100_000)
      const hex = await account.signTransaction(TRANSACTION)
      client.add(hex)

      expect(await account.sendTransaction(hex)).toEqual({ hash: payments(hex).txid, fee: 2_446n })
      expect(client.broadcasts).toEqual([])
    })

    test('should throw if the chain shows another spend of the vault', async () => {
      client.fund(VAULT_ADDRESS, 100_000)
      const hex = await account.signTransaction(TRANSACTION)
      const other = Transaction.fromHex(hex)
      other.outs[0].value = 97_000n
      const otherTxid = client.add(other.toHex())

      const promise = account.sendTransaction(hex)

      await expect(promise).rejects.toBeInstanceOf(VaultSpentError)
      await expect(promise).rejects.toMatchObject({
        reason: VaultErrorReason.VAULT_SPENT,
        txid: otherTxid,
        message: `This vault was already spent by ${otherTxid}.`
      })
      expect(client.broadcasts).toEqual([])
    })

    test('should throw if the deposit the spend commits to is no longer on the chain', async () => {
      client.fund(VAULT_ADDRESS, 100_000)
      const hex = await account.signTransaction(TRANSACTION)
      client._txs.clear()

      const promise = account.sendTransaction(hex)

      await expect(promise).rejects.toBeInstanceOf(TransactionError)
      await expect(promise).rejects.toMatchObject({
        reason: VaultErrorReason.DEPOSIT_MISSING,
        message: 'The deposit the spend commits to is no longer on the chain; the spend was not broadcast.'
      })
    })
  })

  describe('getTransfers', () => {
    test('should return the deposit and the payment of the spend', async () => {
      const txid = client.fund(VAULT_ADDRESS, 100_000)
      const { hash } = await account.sendTransaction(TRANSACTION, 0)

      expect(await account.getTransfers()).toEqual([
        { txid, height: 101, value: 100_000n, vout: 0, direction: 'incoming', recipient: VAULT_ADDRESS, fee: null, address: VAULT_ADDRESS },
        { txid: hash, height: 0, value: 97_554n, vout: 0, direction: 'outgoing', recipient: PAYEE, fee: 2_446n, address: VAULT_ADDRESS }
      ])
    })

    test('should filter by direction', async () => {
      client.fund(VAULT_ADDRESS, 100_000)
      const { hash } = await account.sendTransaction(TRANSACTION, 0)

      const transfers = await account.getTransfers({ direction: 'outgoing' })

      expect(transfers.map(({ txid, direction }) => [txid, direction])).toEqual([[hash, 'outgoing']])
    })

    test('should apply skip and limit', async () => {
      const first = client.fund(VAULT_ADDRESS, 100_000)
      const second = client.fund(VAULT_ADDRESS, 50_000)
      client.fund(VAULT_ADDRESS, 25_000)

      expect((await account.getTransfers({ limit: 1 })).map(({ txid }) => txid)).toEqual([first])
      expect((await account.getTransfers({ skip: 1, limit: 1 })).map(({ txid }) => txid)).toEqual([second])
    })

    test('should return no transfers for an empty vault', async () => {
      expect(await account.getTransfers()).toEqual([])
    })
  })

  describe('cancel', () => {
    test('should return false when no search is running', async () => {
      expect(await account.cancel()).toBe(false)
    })
  })

  describe('sign', () => {
    test('should throw an unsupported operation error', async () => {
      await expect(account.sign('message')).rejects.toThrow(new UnsupportedOperationError('sign(message)'))
    })
  })

  describe('transfer', () => {
    test('should throw an unsupported operation error', async () => {
      await expect(account.transfer({ token: 'dummy-token', recipient: PAYEE, amount: 1 }))
        .rejects.toThrow(new UnsupportedOperationError('transfer(options)'))
    })
  })

  describe('toReadOnlyAccount', () => {
    test('should return a read-only copy of the vault', async () => {
      const readOnlyAccount = await account.toReadOnlyAccount()

      expect(readOnlyAccount).toBeInstanceOf(WalletAccountReadOnlyBtcPqvault)
      expect(await readOnlyAccount.getAddress()).toBe(VAULT_ADDRESS)
    })
  })

  describe('dispose', () => {
    test('should erase the vault key', () => {
      account.dispose()

      expect(account.disposed).toBe(true)
    })
  })
})
