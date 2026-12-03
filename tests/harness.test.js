import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dashboard, settle, waterline } from '../src/harness/dashboard.js'
import { makeHandoff, wikiContext } from '../src/harness/context.js'
import { defaults, settings, mcpServers, fetchQuota } from '../src/gateway/settings.js'

test('热缓存分母、分开统计水位、回合去重、思考已计入输出', () => {
  const d = dashboard()
  waterline(d, { used: 29206, size: 1048576 })
  const usage = {
    inputTokens: 2798,
    outputTokens: 13,
    thoughtTokens: 9,
    cachedReadTokens: 27639,
    cachedWriteTokens: 0,
    totalTokens: 30450
  }
  settle(d, 'A', usage, 2000)
  settle(d, 'A', usage, 100)
  assert.equal(d.turns, 1)
  assert.equal(d.totals.totalTokens, 30450)
  assert.equal((d.last.cacheRatio * 100).toFixed(2), '90.81')
  assert.equal(d.last.tokensPerSecond, 6.5)
  assert.equal(d.context.used, 29206)
})
test('缺失值、零输入和未验证的缓存写入显式未知', () => {
  const d = dashboard()
  settle(d, 'A', null, 0)
  assert.equal(d.last.inputTokens, null)
  assert.equal(d.last.cacheRatio, null)
  assert.equal(d.last.tokensPerSecond, null)
  settle(d, 'B', { inputTokens: 0, cachedReadTokens: 0, cachedWriteTokens: 0 }, 1)
  assert.equal(d.last.cacheRatio, null)
  assert.equal(d.totals.inputTokens, null)
  settle(d, 'C', { inputTokens: 10, cachedReadTokens: 0, cachedWriteTokens: 0 }, 1)
  assert.equal(d.last.cacheRatio, 0)
  settle(d, 'D', { inputTokens: 10, cachedReadTokens: 1, cachedWriteTokens: 3 }, 1)
  assert.equal(d.last.cacheRatio, null)
})
test('接力只携带显式事实并保留可回查来源', () => {
  const s = {
    id: 'parent',
    goal: 'fix',
    facts: ['verified'],
    evidence: ['a.js:2'],
    messages: [{ kind: 'thought', text: 'private' }]
  }
  const h = makeHandoff(s, { facts: ['verified', 'confirmed'], goal: 'ship' })
  assert.deepEqual(h.record, {
    sourceSessionId: 'parent',
    goal: 'ship',
    facts: ['verified', 'confirmed'],
    evidence: ['a.js:2']
  })
  assert.ok(h.text.includes('a.js:2'))
  assert.ok(!h.text.includes('private'))
})
test('预设与 MCP 开关及工具子集', async () => {
  assert.throws(() => settings(defaults, { tools: ['other'] }))
  assert.throws(() => settings(defaults, { threshold: 2 }))
  assert.throws(() => settings(defaults, { rules: ['unknown'] }))
  assert.deepEqual(await mcpServers({ ...defaults, fast: false }, '/missing'), [])
  await assert.rejects(mcpServers(defaults, '/missing'), /agy-fast/)
  const [s] = await mcpServers(settings(defaults, { tools: ['read_slices'] }), process.execPath)
  assert.deepEqual(s.args, [process.execPath, '--tools', 'read_slices'])
})
test('CodeGraph 索引调用与工作区文档限长、空目录、外部符号链接', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'agy-wiki-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cwd = join(dir, 'project')
  await mkdir(cwd)
  assert.equal(await wikiContext(cwd, 'why'), null)
  await writeFile(join(dir, 'other'), 'outside')
  await symlink(join(dir, 'other'), join(cwd, 'CODE_WIKI.md'))
  await writeFile(join(cwd, 'README.md'), 'x'.repeat(16000))
  const w = await wikiContext(cwd, 'hello')
  assert.equal(w.source, 'README.md')
  assert.equal(w.block.resource.text.length, 12000)
  await mkdir(join(cwd, '.codegraph'))
  const g = await wikiContext(cwd, '--test', async (bin, args) => {
    assert.equal(bin, 'codegraph')
    assert.deepEqual(args.slice(-2), ['--', '--test'])
    return { stdout: 'symbol' }
  })
  assert.equal(g.block.type, 'resource')
  assert.equal(g.block.resource.text, 'symbol')
})
test('额度使用官方命令，0 余额和未知值区分', async () => {
  const rows = await fetchQuota(async (bin, args) => {
    assert.equal(bin, 'agy')
    assert.deepEqual(args, ['--settings', '{"modelProvider":""}', 'usage', '--json'])
    return {
      stdout: JSON.stringify({
        command: {
          name: 'usage',
          data: {
            groups: [
              {
                name: 'g',
                buckets: [
                  { id: 'A', remaining_fraction: 0, reset_time: '2026-12-10T00:00:00Z' },
                  { id: 'B', reset_time: '1970-01-01T00:00:00Z' }
                ]
              }
            ]
          }
        }
      })
    }
  })
  assert.equal(rows[0].remaining, 0)
  assert.equal(rows[0].resetTime, '2026-12-10T00:00:00Z')
  assert.equal(rows[1].remaining, null)
  assert.equal(rows[1].resetTime, null)
  await assert.rejects(
    fetchQuota(async () => ({ stdout: '{}' })),
    /额度/
  )
})
