import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { createGateway } from '../src/server.js'
import { AcpClient } from '../src/gateway/acp.js'
import { Store } from '../src/gateway/store.js'

const worker = fileURLToPath(new URL('../fixtures/fake-acp.mjs', import.meta.url))
async function setup(t, extra = {}) {
  const cwd = await mkdtemp(join(tmpdir(), 'agy-gateway-'))
  await writeFile(join(cwd, 'CODE_WIKI.md'), 'from index')
  const dir = join(cwd, 'state')
  const app = await createGateway({
    dir,
    cwd,
    quotaInterval: 0,
    quotaReader: async () => [{ id: 'weekly', remaining: 0.4 }],
    poolOptions: {
      client: (path) => new AcpClient(path, { binary: process.execPath, args: [worker] }),
      fast: async (s) => (s.fast ? [{ name: 'fast', args: s.tools }] : []),
      ...extra
    }
  })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(async () => {
    await app.close()
    await rm(cwd, { recursive: true, force: true })
  })
  const url = 'http://127.0.0.1:' + app.server.address().port
  const req = (path, body) =>
    fetch(
      url + path,
      body === undefined
        ? {}
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    )
  async function api(path, body) {
    const r = await req(path, body)
    const value = await r.json()
    assert.ok(r.ok, JSON.stringify(value))
    return value
  }
  const ws = app.pool.store.data.workspaces[0].id
  const create = (settings = {}) => api('/api/sessions', { workspaceId: ws, settings })
  const post = (id, action, body = {}) => api('/api/sessions/' + id + '/' + action, body)
  const state = () => api('/api/state')
  async function eventually(get) {
    const stop = Date.now() + 4500
    do {
      const value = await get()
      if (value) return value
      await delay(10)
    } while (Date.now() < stop)
    assert.fail('condition timed out')
  }
  const done = (job) =>
    eventually(async () => {
      const j = await api('/api/jobs/' + job.id)
      return ['done', 'failed', 'cancelled', 'partial'].includes(j.status) && j
    })
  return { app, url, req, api, ws, create, post, state, eventually, done, dir, cwd }
}
test('首页、健康、SSE、工作区、额度与非法输入', async (t) => {
  const g = await setup(t)
  assert.equal((await g.api('/health')).ok, true)
  assert.match(await (await g.req('/')).text(), /AGY Desktop/)
  assert.equal((await g.req('/does-not-exist')).status, 404)
  assert.equal((await g.req('/api/workspaces', { path: 'relative' })).status, 400)
  const w = await g.api('/api/workspaces', { path: g.cwd })
  assert.equal(w.id, g.ws)
  assert.equal(
    (
      await fetch(g.url + '/api/quota', {
        method: 'POST',
        headers: { Origin: 'https://other.example', 'Content-Type': 'application/json' },
        body: '{}'
      })
    ).status,
    403
  )
  assert.equal((await fetch(g.url + '/api/quota', { method: 'POST', body: '{}' })).status, 400)
  assert.equal((await g.api('/api/quota', {})).buckets[0].remaining, 0.4)
  const abort = new AbortController()
  const s = await fetch(g.url + '/api/events', { signal: abort.signal })
  const reader = s.body.getReader()
  assert.match(new TextDecoder().decode((await reader.read()).value), /connected/)
  await g.create()
  assert.match(new TextDecoder().decode((await reader.read()).value), /changed/)
  abort.abort()
})
test('Bot 事件重投与队列、Wiki 注入、权限回传、模型恢复和 Fork', async (t) => {
  const g = await setup(t)
  const s = await g.create({ tools: ['read_slices'] })
  const event = { eventId: 'one', sessionId: s.id, text: 'tool' }
  const jobs = await Promise.all([g.api('/api/bot/events', event), g.api('/api/bot/events', event)])
  assert.equal(jobs[0].id, jobs[1].id)
  assert.equal((await g.req('/api/bot/events', { ...event, text: 'diff' })).status, 400)
  const next = await g.post(s.id, 'prompt', { eventId: 'two', text: 'inspect' })
  const perm = await g.eventually(async () => (await g.api('/api/jobs/' + jobs[0].id)).permissions?.[0])
  assert.equal((await g.api('/api/jobs/' + next.id)).status, 'queued')
  assert.equal((await g.req('/api/permissions/' + perm.id, { optionId: 'always' })).status, 400)
  await g.api('/api/permissions/' + perm.id, { optionId: 'once' })
  assert.equal((await g.done(jobs[0])).result.answer, 'allowed')
  const inspect = JSON.parse((await g.done(next)).result.answer)
  assert.equal(inspect.blocks[1].resource.text, 'from index')
  assert.deepEqual(inspect.config.mcpServers[0].args, ['read_slices'])
  assert.match(inspect.config._meta.antigravity.systemPrompt.append, /测试/)
  await g.post(s.id, 'model', { value: 'carbon' })
  assert.equal((await g.post(s.id, 'resume')).model, 'carbon')
  const fork = await g.post(s.id, 'fork')
  assert.equal(fork.parentId, s.id)
  assert.equal(fork.model, 'carbon')
  assert.notEqual(fork.id, s.id)
  const loaded = await g.post(s.id, 'load')
  assert.deepEqual(
    loaded.messages.filter((m) => m.kind !== 'context').map((m) => m.text),
    ['loaded question', 'loaded reply']
  )
  assert.equal(loaded.metrics.turns, 2)
  const toggled = await g.post(s.id, 'settings', { fast: false, wiki: false })
  assert.equal(toggled.model, 'carbon')
  const after = JSON.parse(
    (await g.done(await g.post(s.id, 'prompt', { eventId: 'three', text: 'inspect' }))).result.answer
  )
  assert.deepEqual(after.config.mcpServers, [])
  assert.equal(after.blocks.length, 1)
  assert.throws(() => new Store(g.dir), /locked/)
  await g.app.close()
  const persisted = new Store(g.dir)
  t.after(() => persisted.close())
  assert.equal(persisted.data.jobs.find((j) => j.id === jobs[0].id).status, 'done')
  assert.equal(persisted.data.sessions.find((x) => x.id === s.id).metrics.turns, 3)
})
test('手动交接和达水位自动接力，后续旧入口路由到子会话', async (t) => {
  const g = await setup(t)
  const s = await g.create({ threshold: 0.75 })
  const parentJob = await g.done(
    await g.post(s.id, 'prompt', { eventId: 'first', text: 'goal\n已确认：fixture passed\n证据：test.js:3' })
  )
  const childId = parentJob.result.nextId
  assert.ok(childId && childId !== s.id)
  const next = await g.done(await g.post(s.id, 'prompt', { eventId: 'second', text: 'inspect' }))
  assert.equal(next.activeId, childId)
  const info = JSON.parse(next.result.answer)
  assert.match(info.config._meta.antigravity.systemPrompt.append, new RegExp(s.id))
  assert.match(info.config._meta.antigravity.systemPrompt.append, /fixture passed/)
  assert.match(info.config._meta.antigravity.systemPrompt.append, /test.js:3/)
  const manual = await g.post(childId, 'compact', {
    goal: 'ship',
    facts: ['tests pass'],
    evidence: ['file:1']
  })
  assert.equal(manual.handoff.record.sourceSessionId, childId)
  assert.equal(manual.handoff.record.goal, 'ship')
  assert.ok(manual.handoff.record.facts.includes('tests pass'))
  assert.ok(manual.handoff.record.evidence.includes('file:1'))
  assert.equal(manual.metrics.turns, 0)
})
test('拒绝和取消不会放行工具，进程退出后可继续且不会重发旧任务', async (t) => {
  const g = await setup(t),
    s = await g.create()
  const j = await g.post(s.id, 'prompt', { eventId: 'deny', text: 'tool' })
  const p = await g.eventually(async () => (await g.state()).permissions[0])
  await g.api('/api/permissions/' + p.id, { optionId: null })
  const denied = await g.done(j)
  assert.equal(denied.result.answer, 'denied')
  assert.equal(denied.status, 'partial')
  assert.equal(denied.result.tools[0].status, 'failed')
  const waiting = await g.post(s.id, 'prompt', { eventId: 'cancel', text: 'wait' })
  await g.eventually(async () => (await g.api('/api/jobs/' + waiting.id)).status === 'running')
  await g.post(s.id, 'cancel')
  assert.equal((await g.done(waiting)).status, 'cancelled')
  const crashed = await g.post(s.id, 'prompt', { eventId: 'crash', text: 'crash' })
  assert.equal((await g.done(crashed)).status, 'failed')
  const recovered = await g.done(await g.post(s.id, 'prompt', { eventId: 'recover', text: 'again' }))
  assert.equal(recovered.result.answer, 'reply again')
})
test('网关重启将未结算事件标记为中断，保留去重记录', async (t) => {
  const g = await setup(t)
  g.app.pool.store.data.jobs.push({ id: 'x', eventId: 'durable', status: 'running' })
  g.app.pool.store.save()
  await g.app.close()
  const reopened = new Store(g.dir)
  t.after(() => reopened.close())
  assert.equal(reopened.data.jobs[0].status, 'interrupted')
  assert.equal(reopened.data.jobs[0].eventId, 'durable')
})

test('空闲子进程回收后按原模型续接', async (t) => {
  const g = await setup(t, { idleMs: 35 })
  const session = await g.create()
  await g.post(session.id, 'model', { value: 'carbon' })
  await g.eventually(() => !g.app.pool.links.has(session.id))
  const job = await g.done(await g.post(session.id, 'prompt', { eventId: 'idle', text: 'inspect' }))
  assert.equal(JSON.parse(job.result.answer).model, 'carbon')
})

test('MCP 切换失败保留当前配置与工作进程', async (t) => {
  const g = await setup(t, {
    fast: async (cfg) => {
      if (cfg.fast) throw new Error('missing plugin')
      return []
    }
  })
  const s = await g.create({ fast: false })
  assert.equal((await g.req('/api/sessions/' + s.id + '/settings', { fast: true })).status, 400)
  assert.equal((await g.state()).sessions[0].settings.fast, false)
  assert.equal(
    (await g.done(await g.post(s.id, 'prompt', { eventId: 'after-error', text: 'ready' }))).result.answer,
    'reply ready'
  )
})

test('索引等待期间取消，禁止在取消之后提交 prompt', async (t) => {
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const g = await setup(t, {
    wiki: async () => {
      started.resolve()
      await release.promise
      return null
    }
  })
  const s = await g.create()
  const j = await g.post(s.id, 'prompt', { eventId: 'cancel-before-send', text: 'message' })
  await started.promise
  await g.post(s.id, 'cancel')
  release.resolve()
  assert.equal((await g.done(j)).status, 'cancelled')
  assert.equal((await g.state()).sessions[0].metrics.turns, 0)
})

test('自定义 IM 适配器可将平台消息映射到统一队列', async (t) => {
  const g = await setup(t)
  const s = await g.create()
  const adapter = { name: 'example-im', normalize: (m) => ({ eventId: m.id, sessionId: s.id, text: m.body }) }
  const incoming = { id: 'incoming-1', body: 'hi' }
  const job = g.app.inbox.accept(adapter, incoming)
  assert.equal(g.app.inbox.accept(adapter, incoming).id, job.id)
  assert.equal((await g.done(job)).result.answer, 'reply hi')
  assert.equal((await g.state()).jobs[0].source, 'example-im')
})

test('关闭 fast 或限定工具后，宿主全局插件的同名审批也会被拒绝', async (t) => {
  const g = await setup(t)
  const s = await g.create({ fast: false })
  for (const name of ['mcp_agy-fast_read_slices', 'mcp_agy-fast_fast_read_slices']) {
    const reply = await g.done(await g.post(s.id, 'prompt', { eventId: name, text: name }))
    assert.equal(reply.status, 'partial')
    assert.equal(reply.result.tools[0].status, 'failed')
  }
  await g.post(s.id, 'settings', { fast: true, tools: ['quick_outline'] })
  const limited = await g.done(
    await g.post(s.id, 'prompt', { eventId: 'subset', text: 'mcp_agy-fast_fast_read_slices' })
  )
  assert.equal(limited.status, 'partial')
  assert.equal((await g.state()).permissions.length, 0)
})
