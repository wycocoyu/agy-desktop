import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'
import { AcpClient } from './acp.js'
import { settings, defaults, mcpServers } from './settings.js'
import { presets, wikiContext, makeHandoff } from '../harness/context.js'
import { dashboard, settle, waterline } from '../harness/dashboard.js'

function message(list, kind, text) {
  if (!text) return
  if (list.at(-1)?.kind === kind && ['assistant', 'thought'].includes(kind)) list.at(-1).text += text
  else list.push({ kind, text })
}
function applyUpdate(list, update) {
  const kind = {
    agent_message_chunk: 'assistant',
    agent_thought_chunk: 'thought',
    user_message_chunk: 'user'
  }[update.sessionUpdate]
  if (kind) message(list, kind, update.content?.text)
  if (kind === 'user' && update.content?.type === 'resource') {
    const r = update.content.resource
    list.push({ kind: 'context', text: r.uri, uri: r.uri, chars: r.text?.length || 0 })
  }
  if (['tool_call', 'tool_call_update'].includes(update.sessionUpdate)) {
    const boundary = list.findLastIndex((m) => m.kind === 'user')
    let item = list.findLast((m, i) => i > boundary && m.kind === 'tool' && m.id === update.toolCallId)
    if (!item) {
      item = { kind: 'tool', id: update.toolCallId }
      list.push(item)
    }
    if (update.title) item.text = update.title
    if (update.status) item.status = update.status
  }
}

export class Pool extends EventEmitter {
  constructor(
    store,
    {
      client = (cwd, config) =>
        new AcpClient(cwd, {
          env: {
            ...process.env,
            AGY_FAST_AUTO_UPDATE: 'off',
            ...(config.fast ? { AGY_FAST_TOOLS: config.tools.join(',') } : {})
          }
        }),
      wiki = wikiContext,
      fast = mcpServers,
      idleMs = 300000
    } = {}
  ) {
    super()
    this.store = store
    this.createClient = client
    this.wiki = wiki
    this.fast = fast
    this.links = new Map()
    this.clients = new Set()
    this.locks = new Map()
    this.approvals = new Map()
    this.reaper = setInterval(
      () => {
        for (const [id, client] of this.links) {
          if (!this.locks.has(id) && Date.now() - client.lastUsed >= idleMs) client.close()
        }
      },
      Math.max(10, Math.min(idleMs, 30000))
    ).unref()
  }

  changed(persist = false) {
    if (persist) this.store.save()
    this.emit('change')
  }
  session(id) {
    const s = this.store.data.sessions.find((s) => s.id === id)
    if (!s) throw new Error('会话不存在')
    return s
  }
  async workspace(path) {
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('请输入工作区的绝对路径')
    const cwd = await realpath(path)
    if (!(await stat(cwd)).isDirectory()) throw new Error('工作区必须是目录')
    let ws = this.store.data.workspaces.find((w) => w.cwd === cwd)
    if (!ws) {
      ws = { id: randomUUID(), cwd, name: basename(cwd) || cwd }
      this.store.data.workspaces.push(ws)
      this.changed(true)
    }
    return ws
  }
  serial(id, action) {
    this.session(id)
    const before = this.locks.get(id) || Promise.resolve()
    const current = before
      .catch(() => {})
      .then(() => {
        if (this.closing) throw new Error('网关正在关闭')
        return action()
      })
    this.locks.set(id, current)
    const release = () => {
      const client = this.links.get(id)
      if (client) client.lastUsed = Date.now()
      if (this.locks.get(id) === current) this.locks.delete(id)
    }
    current.then(release, release)
    return current
  }

  // Prepare the replacement before retiring a working transport.
  async attach(method, s, { sourceId, replay = false, desired = s.model, configuration = s.settings } = {}) {
    const servers = await this.fast(configuration)
    if (this.closing) throw new Error('网关正在关闭')
    const client = this.createClient(s.cwd, configuration)
    this.clients.add(client)
    let staging = true
    const history = []
    client.on('disconnect', () => {
      this.clients.delete(client)
      if (this.links.get(s.id) === client) this.links.delete(s.id)
      for (const [key, p] of this.approvals) if (p.client === client) this.approvals.delete(key)
      this.changed()
    })
    client.on('notification', (method, p) => {
      if (method !== 'session/update' || !p?.update) return
      if (staging) {
        if (replay) applyUpdate(history, p.update)
        return
      }
      if (p.sessionId !== s.id || this.links.get(s.id) !== client) return
      const u = p.update
      if (u.sessionUpdate === 'usage_update') {
        waterline(s.metrics, u)
        client.freshWaterline = true
      }
      if (u.sessionUpdate === 'config_option_update' && u.configOptions) this.config(s, u.configOptions)
      applyUpdate(s.messages, u)
      this.changed()
    })
    client.on('permission', (p, respond) => {
      if (staging || p.sessionId !== s.id || !s.busy) {
        respond({ outcome: 'cancelled' })
        return
      }
      // AGY may also expose the user's global plugin under the nested fast_ name.
      const names = [p.toolCall?.name, p.toolCall?.title]
      const tool = names
        .map((name) => name?.match(/^(?:Run )?mcp_agy-fast_(?:fast_)?([a-z0-9_]+)$/)?.[1])
        .find(Boolean)
      if (tool && (!s.settings.fast || !s.settings.tools.includes(tool))) {
        message(s.messages, 'notice', '当前 Harness 设置已阻止 agy-fast 工具 ' + tool)
        respond({ outcome: 'cancelled' })
        this.changed()
        return
      }
      const id = randomUUID()
      const options = p.options.filter((o) => ['allow_once', 'reject_once'].includes(o.kind))
      this.approvals.set(id, {
        client,
        respond,
        view: {
          id,
          sessionId: s.id,
          title: p.toolCall?.title || '工具请求',
          input: JSON.stringify(p.toolCall?.rawInput ?? p.toolCall?.args ?? {}).slice(0, 8000),
          options
        }
      })
      this.changed()
    })
    try {
      const handshake = await client.request('initialize', {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: 'agy-desktop', version: '0.1.0' }
      })
      if (handshake.protocolVersion !== 1) throw new Error('需要 ACP 协议版本 1')
      client.capabilities = handshake.agentCapabilities || {}
      const params = { cwd: s.cwd, mcpServers: servers }
      if (sourceId) params.sessionId = sourceId
      const append = [...configuration.rules.map((k) => presets[k]), s.handoff?.text]
        .filter(Boolean)
        .join('\n\n')
      if (append && client.capabilities._meta?.antigravity?.systemPrompt?.append) {
        params._meta = { antigravity: { systemPrompt: { append } } }
      } else if (append) throw new Error('此 AGY 版本不支持追加规则或交接提示')
      const result = await client.request(method, params)
      const id = result.sessionId || sourceId
      if (
        !id ||
        (['session/load', 'session/resume'].includes(method) && id !== sourceId) ||
        (method === 'session/fork' && id === sourceId)
      )
        throw new Error('ACP 返回了无效的会话 ID')
      let options = result.configOptions || []
      const selected = () => options.find((o) => o.id === 'model')?.currentValue
      if (desired && selected() !== desired) {
        options = (
          await client.request('session/set_config_option', {
            sessionId: id,
            configId: 'model',
            value: desired
          })
        ).configOptions
        if (selected() !== desired) throw new Error('恢复后模型校验失败')
      }
      const old = this.links.get(id)
      s.id = id
      this.config(s, options)
      if (replay && history.length) {
        const localSources = s.messages.filter((m) => m.kind === 'context')
        for (const item of localSources)
          if (!history.some((m) => m.kind === 'context' && m.uri === item.uri)) history.push(item)
        s.messages = history
      }
      client.lastUsed = Date.now()
      this.links.set(id, client)
      staging = false
      old?.close()
      return client
    } catch (error) {
      client.close()
      throw error
    }
  }

  config(s, options) {
    const opt = options.find((o) => o.id === 'model')
    if (opt) {
      s.model = opt.currentValue
      s.models = opt.options || []
    }
  }
  async create(workspaceId, config = {}, options = {}) {
    const ws = this.store.data.workspaces.find((w) => w.id === workspaceId)
    if (!ws) throw new Error('工作区不存在')
    const s = {
      workspaceId,
      cwd: ws.cwd,
      id: null,
      parentId: options.parentId || null,
      relation: options.relation || null,
      title: options.title || '新会话',
      goal: options.handoff?.record.goal || '',
      facts: options.handoff?.record.facts || [],
      evidence: options.handoff?.record.evidence || [],
      handoff: options.handoff || null,
      settings: settings(defaults, config),
      messages: [],
      metrics: dashboard(),
      model: options.model || null,
      models: [],
      busy: false,
      createdAt: new Date().toISOString()
    }
    await this.attach(options.relation === 'fork' ? 'session/fork' : 'session/new', s, {
      sourceId: options.relation === 'fork' ? s.parentId : undefined
    })
    this.store.data.sessions.push(s)
    this.changed(true)
    return s
  }
  connected(s) {
    return this.links.get(s.id) || this.attach('session/resume', s, { sourceId: s.id })
  }

  async action(id, name, body = {}) {
    const s = this.session(id)
    return this.serial(id, async () => {
      if (name === 'resume' || name === 'load')
        await this.attach('session/' + name, s, { sourceId: id, replay: name === 'load' })
      else if (name === 'fork') {
        const child = await this.create(s.workspaceId, s.settings, {
          parentId: id,
          relation: 'fork',
          model: s.model,
          title: s.title + ' · 分支'
        })
        child.messages = structuredClone(s.messages)
        child.goal = s.goal
        child.facts = [...s.facts]
        child.evidence = [...s.evidence]
        this.changed(true)
        return child
      } else if (name === 'compact') return this.compact(s, body)
      else if (name === 'model') {
        if (!s.models.some((o) => o.value === body.value)) throw new Error('模型不在可选范围')
        const client = await this.connected(s)
        const result = await client.request('session/set_config_option', {
          sessionId: id,
          configId: 'model',
          value: body.value
        })
        this.config(s, result.configOptions)
        if (s.model !== body.value) throw new Error('模型切换未获确认')
      } else if (name === 'settings') {
        const next = settings(s.settings, body)
        const prev = s.settings
        if (
          next.fast !== prev.fast ||
          String(next.tools) !== String(prev.tools) ||
          String(next.rules) !== String(prev.rules)
        ) {
          await this.attach('session/resume', s, { sourceId: id, configuration: next })
        }
        s.settings = next
      } else throw new Error('未知会话操作')
      this.changed(true)
      return s
    })
  }
  async compact(s, input) {
    if (input.goal !== undefined && typeof input.goal !== 'string') throw new Error('目标必须是字符串')
    for (const key of ['facts', 'evidence'])
      if (
        input[key] !== undefined &&
        (!Array.isArray(input[key]) || !input[key].every((v) => typeof v === 'string'))
      )
        throw new Error('交接条目必须是字符串列表')
    const handoff = makeHandoff(s, input)
    return this.create(s.workspaceId, s.settings, {
      parentId: s.id,
      relation: 'compact',
      model: s.model,
      handoff,
      title: s.title + ' · 接力'
    })
  }

  prompt(id, text, job, progress) {
    return this.serial(id, async () => {
      const s = this.session(id)
      if (s.successorId) return this.prompt(s.successorId, text, job, progress)
      const client = await this.connected(s)
      s.busy = true
      s.currentJob = job
      s.cancelRequested = false
      if (!s.goal) {
        s.goal = text
        s.title = text.slice(0, 44)
      }
      message(s.messages, 'user', text)
      progress(s.id)
      this.changed(true)
      try {
        for (const line of text.split('\n')) {
          const fact = line.match(/^已确认[：:]\s*(.+)/)
          const evidence = line.match(/^证据[：:]\s*(.+)/)
          if (fact && !s.facts.includes(fact[1])) s.facts.push(fact[1])
          if (evidence && !s.evidence.includes(evidence[1])) s.evidence.push(evidence[1])
        }
        const blocks = [{ type: 'text', text }]
        if (s.settings.wiki && client.capabilities.promptCapabilities?.embeddedContext) {
          const context = await this.wiki(s.cwd, text)
          if (context) {
            blocks.push(context.block)
            s.messages.push({ kind: 'context', text: context.source, uri: context.uri, chars: context.chars })
            if (!s.evidence.includes(context.uri)) s.evidence.push(context.uri)
          }
        }
        this.changed()
        if (s.cancelRequested) return { sessionId: s.id, answer: '', stopReason: 'cancelled', nextId: null }
        client.freshWaterline = false
        const start = performance.now()
        const marker = s.messages.length
        const result = await client.request(
          'session/prompt',
          { sessionId: s.id, prompt: blocks },
          15 * 60 * 1000
        )
        settle(s.metrics, job, result.usage, Math.round(performance.now() - start))
        const messages = s.messages.slice(marker)
        const answer = messages
          .filter((m) => m.kind === 'assistant')
          .map((m) => m.text)
          .join('')
        const tools = messages
          .filter((m) => m.kind === 'tool')
          .map(({ id, text, status }) => ({ id, title: text, status }))
        const { used, size } = s.metrics.context
        let nextId = null
        if (
          result.stopReason === 'end_turn' &&
          client.freshWaterline &&
          s.settings.threshold &&
          size &&
          used / size >= s.settings.threshold
        ) {
          try {
            const child = await this.compact(s, {})
            nextId = s.successorId = child.id
          } catch (error) {
            message(s.messages, 'notice', '自动接力失败：' + error.message)
          }
        }
        return { sessionId: s.id, answer, tools, stopReason: result.stopReason, nextId }
      } catch (error) {
        message(s.messages, 'notice', error.message)
        throw error
      } finally {
        this.clearApprovals(s.id)
        s.busy = false
        s.currentJob = null
        s.cancelRequested = false
        this.changed(true)
      }
    })
  }
  decide(id, optionId) {
    const p = this.approvals.get(id)
    if (!p) throw new Error('审批已失效')
    if (optionId !== null && !p.view.options.some((o) => o.optionId === optionId))
      throw new Error('审批选项无效')
    p.respond(optionId === null ? { outcome: 'cancelled' } : { outcome: 'selected', optionId })
    this.approvals.delete(id)
    this.changed()
  }
  clearApprovals(id) {
    for (const [key, p] of this.approvals) if (p.view.sessionId === id) this.decide(key, null)
  }
  cancel(id) {
    const s = this.session(id)
    if (!s.busy) throw new Error('当前没有运行中的回合')
    s.cancelRequested = true
    this.clearApprovals(id)
    this.links.get(id)?.send({ method: 'session/cancel', params: { sessionId: id } })
  }
  close() {
    this.closing = true
    clearInterval(this.reaper)
    for (const client of this.clients) client.close()
  }
}
