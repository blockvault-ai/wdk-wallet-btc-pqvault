import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * A bitcoind regtest node, started from the binaries in BITCOIN_BIN.
 */
export class BitcoindRegtest {
  constructor (bin) {
    this._bin = bin
    this._port = 18000 + Math.floor(Math.random() * 1000)
    this._dir = mkdtempSync(join(tmpdir(), 'pqvault-regtest-'))
    this._daemon = null
  }

  async start () {
    this._daemon = spawn(join(this._bin, 'bitcoind'), [
      `-datadir=${this._dir}`, '-regtest', `-rpcport=${this._port}`, '-listen=0', '-txindex=1', '-fallbackfee=0.0001'
    ], { stdio: 'ignore' })

    for (let i = 0; i < 100; i += 1) {
      try {
        await this.rpc('getblockcount')
        return
      } catch {
        await new Promise(resolve => setTimeout(resolve, 200))
      }
    }

    throw new Error('bitcoind did not start.')
  }

  async stop () {
    if (this._daemon) {
      const exited = new Promise(resolve => this._daemon.once('exit', resolve))
      await this.rpc('stop').catch(() => {})
      await exited
    }

    rmSync(this._dir, { recursive: true, force: true })
  }

  async rpc (method, params = [], wallet = '') {
    const cookie = readFileSync(join(this._dir, 'regtest', '.cookie'), 'utf8')
    const path = wallet ? `wallet/${wallet}` : ''

    const response = await fetch(`http://127.0.0.1:${this._port}/${path}`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(cookie).toString('base64')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '1.0', id: 1, method, params })
    })

    const { result, error } = await response.json()

    if (error) {
      throw new Error(`${method}: ${error.message}`)
    }

    return result
  }
}

/**
 * An IBtcClient over the RPC of a bitcoind node, for the addresses imported
 * into its watch-only wallet.
 */
export class BitcoindClient {
  constructor (node, wallet) {
    this._node = node
    this._wallet = wallet
  }

  async connect () {}

  async close () {}

  async reconnect () {}

  async getHistory (address) {
    const entries = await this._node.rpc('listtransactions', ['*', 1000, 0, true], this._wallet)
    const tip = await this._node.rpc('getblockcount')
    const heights = new Map(entries.map(({ txid, confirmations }) => [txid, confirmations > 0 ? tip - confirmations + 1 : 0]))

    return [...heights].map(([txHash, height]) => ({ tx_hash: txHash, height }))
  }

  async listUnspent (address) {
    const unspent = await this._node.rpc('listunspent', [0, 9999999, [address], true], this._wallet)
    const tip = await this._node.rpc('getblockcount')

    return unspent.map(({ txid, vout, amount, confirmations }) => ({
      tx_hash: txid,
      tx_pos: vout,
      value: Math.round(amount * 1e8),
      height: confirmations > 0 ? tip - confirmations + 1 : 0
    }))
  }

  async getBalance (address) {
    const unspent = await this.listUnspent(address)

    return { confirmed: unspent.reduce((sum, { value }) => sum + value, 0) }
  }

  async getTransaction (txid) {
    return await this._node.rpc('getrawtransaction', [txid, false])
  }

  async getBlockHeight () {
    return await this._node.rpc('getblockcount')
  }

  async estimateFee (blocks) {
    return 0.00002
  }

  async broadcast (hex) {
    return await this._node.rpc('sendrawtransaction', [hex])
  }
}
