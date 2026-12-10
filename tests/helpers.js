import { address as btcAddress, networks, Transaction } from 'bitcoinjs-lib'

let fundings = 0

function toHex (bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

function txidOf (hash) {
  return toHex(Uint8Array.from(hash).reverse())
}

/**
 * An in-memory bitcoin chain behind the IBtcClient interface: real bitcoinjs
 * transactions, a tip height and a mempool.
 */
export class DummyBtcClient {
  constructor (network = networks.regtest) {
    this._network = network
    this._txs = new Map()
    this._tip = 100
    this.broadcasts = []
    this.feeRate = 0.00002
  }

  async connect () {}

  async close () {}

  async reconnect () {}

  fund (to, value, { confirmed = true } = {}) {
    fundings += 1

    const tx = new Transaction()
    tx.version = 2
    tx.addInput(new Uint8Array(32), 0xffffffff, 0xffffffff, Uint8Array.of(fundings & 0xff, fundings >> 8))
    tx.addOutput(btcAddress.toOutputScript(to, this._network), BigInt(value))

    if (confirmed) {
      this._tip += 1
    }

    this._txs.set(tx.getId(), { tx, height: confirmed ? this._tip : 0 })

    return tx.getId()
  }

  add (hex, { confirmed = false } = {}) {
    const tx = Transaction.fromHex(hex)

    if (confirmed) {
      this._tip += 1
    }

    this._txs.set(tx.getId(), { tx, height: confirmed ? this._tip : 0 })

    return tx.getId()
  }

  mine (blocks = 1) {
    this._tip += 1

    for (const entry of this._txs.values()) {
      if (entry.height === 0) {
        entry.height = this._tip
      }
    }

    this._tip += blocks - 1
  }

  _outputsOf (address) {
    const script = toHex(btcAddress.toOutputScript(address, this._network))
    const outputs = []

    for (const [txid, { tx, height }] of this._txs) {
      tx.outs.forEach((out, vout) => {
        if (toHex(out.script) === script) {
          outputs.push({ txid, vout, value: Number(out.value), height })
        }
      })
    }

    return outputs
  }

  _spenderOf (txid, vout) {
    for (const [id, { tx }] of this._txs) {
      if (tx.ins.some(input => txidOf(input.hash) === txid && input.index === vout)) {
        return id
      }
    }

    return null
  }

  async getHistory (address) {
    const ids = new Set()

    for (const { txid, vout } of this._outputsOf(address)) {
      ids.add(txid)

      const spender = this._spenderOf(txid, vout)

      if (spender) {
        ids.add(spender)
      }
    }

    return [...ids].map(txid => ({ tx_hash: txid, height: this._txs.get(txid).height }))
  }

  async listUnspent (address) {
    return this._outputsOf(address)
      .filter(({ txid, vout }) => !this._spenderOf(txid, vout))
      .map(({ txid, vout, value, height }) => ({ tx_hash: txid, tx_pos: vout, value, height }))
  }

  async getBalance (address) {
    const unspent = await this.listUnspent(address)

    return { confirmed: unspent.reduce((sum, { value }) => sum + value, 0) }
  }

  async getTransaction (txid) {
    const entry = this._txs.get(txid)

    if (!entry) {
      throw new Error(`Unknown transaction: ${txid}.`)
    }

    return entry.tx.toHex()
  }

  async getBlockHeight () {
    return this._tip
  }

  async estimateFee (blocks) {
    return this.feeRate
  }

  async broadcast (hex) {
    this.broadcasts.push(hex)

    const tx = Transaction.fromHex(hex)

    if (!this._txs.has(tx.getId())) {
      this._txs.set(tx.getId(), { tx, height: 0 })
    }

    return tx.getId()
  }
}

/**
 * A spend store that keeps the first spend of each address in memory.
 */
export class MemorySpendStore {
  constructor () {
    this._spends = new Map()
  }

  async get (address) {
    return this._spends.get(address) ?? null
  }

  async put (spend) {
    if (!this._spends.has(spend.address)) {
      this._spends.set(spend.address, spend)
    }
  }
}
