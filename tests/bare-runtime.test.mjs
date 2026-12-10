import test from 'brittle'

import { createPqsbClient } from '@blockvault-ai/pqsb' with { imports: 'bare-wdk-runtime/imports' }
import { inlinePort } from '@blockvault-ai/pqsb/inline' with { imports: 'bare-wdk-runtime/imports' }
import { loadPqsbModule } from '@blockvault-ai/pqsb/node' with { imports: 'bare-wdk-runtime/imports' }

import { Transaction } from 'bitcoinjs-lib' with { imports: 'bare-wdk-runtime/imports' }

import WalletManagerBtcPqvault, {
  VaultAlreadySignedError,
  VaultErrorReason,
  VaultSpentError,
  WalletAccountBtcPqvault,
  WalletAccountReadOnlyBtcPqvault
} from '../bare.js'

import { DummyBtcClient, MemorySpendStore } from './helpers.js' with { imports: 'bare-wdk-runtime/imports' }

const SEED_PHRASE = 'cook voyage document eight skate token alien guide drink uncle term abuse'

const VAULT_ADDRESS = 'bcrt1q9hwyrwykf0ku0hqjtccuj52chf2gsqnwamaa85yxq2al3xtxk4zsx2ehue'

const PAYEE = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080'

function createInlinePqsbClient () {
  return createPqsbClient(() => inlinePort({ loadModule: loadPqsbModule }), { cpuWorkers: 1 })
}

test('bare runtime: exports the vault wallet API', (t) => {
  t.is(typeof WalletManagerBtcPqvault, 'function')
  t.is(typeof WalletAccountBtcPqvault, 'function')
  t.is(typeof WalletAccountReadOnlyBtcPqvault, 'function')
  t.is(typeof VaultAlreadySignedError, 'function')
  t.is(typeof VaultSpentError, 'function')
  t.is(VaultErrorReason.VAULT_ALREADY_SIGNED, 'VAULT_ALREADY_SIGNED')
})

test('bare runtime: derives a vault and reads its status', async (t) => {
  const pqsbClient = createInlinePqsbClient()
  const wallet = new WalletManagerBtcPqvault(SEED_PHRASE, { network: 'regtest', level: 64, client: new DummyBtcClient(), pqsbClient })

  const account = await wallet.getAccount(0)

  t.is(await account.getAddress(), VAULT_ADDRESS)
  t.is(account.path, "m/9393'/1'/0'")
  t.is((await account.getVaultStatus()).state, 'empty')
  t.alike(await account.getMaxSpendable(), { amount: 0n, fee: 0n, changeValue: 0n })

  wallet.dispose()
  pqsbClient.dispose()
})

test('bare runtime: signs and sends the vault spend', async (t) => {
  const pqsbClient = createInlinePqsbClient()
  const client = new DummyBtcClient()
  const spendStore = new MemorySpendStore()
  const wallet = new WalletManagerBtcPqvault(SEED_PHRASE, { network: 'regtest', level: 64, client, pqsbClient, spendStore })

  const account = await wallet.getAccount(0)
  client.fund(VAULT_ADDRESS, 100_000)

  const { hash, fee } = await account.sendTransaction({ to: PAYEE, value: 97_554n }, 0)

  t.is(client.broadcasts.length, 1)
  t.is(hash, Transaction.fromHex(client.broadcasts[0]).getId())
  t.is(fee, 2_446n)
  t.is((await spendStore.get(VAULT_ADDRESS)).txid, hash)
  t.is((await account.getVaultStatus()).state, 'broadcast')

  wallet.dispose()
  pqsbClient.dispose()
})
