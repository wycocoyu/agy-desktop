import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { EventEmitter } from 'node:events'

export class AcpClient extends EventEmitter {
  constructor(
    cwd,
    {
      binary = 'agy',
      env = process.env,
      args = ['acp', '--stdio', '--process-per-session', '--include-default-customizations=false']
    } = {}
  ) {
    super()
    this.pending = new Map()
    this.sequence = 0
    this.process = spawn(binary, args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] })
    this.process.on('error', (error) => this.fail(error))
    this.process.on('close', (code, signal) => this.fail(new Error(`ACP 已断开连接 (${signal || code})`)))
    this.process.stdin.on('error', (error) => this.fail(error))
    const lines = createInterface({ input: this.process.stdout, crlfDelay: Infinity })
    lines.on('line', (line) => {
      try {
        this.receive(JSON.parse(line))
      } catch (error) {
        this.fail(error)
      }
    })
  }

  send(payload) {
    if (this.closed) throw new Error('ACP 已断开连接')
    this.process.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...payload }) + '\n')
  }

  request(method, params, timeout = 90000) {
    if (this.closed) return Promise.reject(new Error('ACP 已断开连接'))
    const id = ++this.sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error(`ACP 超时 ${method}`)), timeout)
      timer.unref()
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.send({ id, method, params })
      } catch (error) {
        this.fail(error)
      }
    })
  }

  receive(frame) {
    if (frame.jsonrpc !== '2.0') throw new Error('无效的 JSON-RPC 版本')
    if (frame.method) {
      if (frame.id === undefined) this.emit('notification', frame.method, frame.params)
      else if (frame.method === 'session/request_permission') {
        this.emit('permission', frame.params, (outcome) => {
          if (!this.closed) this.send({ id: frame.id, result: { outcome } })
        })
      } else this.send({ id: frame.id, error: { code: -32601, message: 'Method not supported' } })
      return
    }
    const entry = this.pending.get(frame.id)
    if (!entry) return
    clearTimeout(entry.timer)
    this.pending.delete(frame.id)
    if (frame.error) entry.reject(new Error(frame.error.message || 'ACP 请求失败'))
    else entry.resolve(frame.result)
  }

  fail(error) {
    if (this.closed) return
    this.closed = true
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(error)
    }
    this.pending.clear()
    this.process.stdin.destroy()
    this.process.kill()
    this.emit('disconnect', error)
  }

  close() {
    this.fail(new Error('ACP 连接已关闭'))
  }
}
