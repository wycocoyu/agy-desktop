import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { AcpClient } from '../src/gateway/acp.js'
const args = [fileURLToPath(new URL('../fixtures/fake-acp.mjs', import.meta.url))]
function client(t) {
  const c = new AcpClient(process.cwd(), { binary: process.execPath, args })
  t.after(() => c.close())
  return c
}
test('分片 UTF-8 与逆序 JSON-RPC 回包按 ID 配对', async (t) => {
  const c = client(t)
  assert.equal(await c.request('fixture/fragment', {}), '你好')
  const values = await Promise.all([
    c.request('fixture/echo', { value: 'a', delay: 20 }),
    c.request('fixture/echo', { value: 'b', delay: 1 })
  ])
  assert.deepEqual(values, ['a', 'b'])
  await assert.rejects(c.request('other', {}), /unknown/)
})
test('损坏的 JSON 令所有未决请求退出', async (t) => {
  const c = client(t)
  await assert.rejects(
    Promise.all([c.request('fixture/invalid', {}), c.request('fixture/echo', { value: 1, delay: 300 })])
  )
  assert.ok(c.closed)
})
test('超时关闭传输并拒绝后续请求', async (t) => {
  const c = client(t)
  await assert.rejects(c.request('fixture/echo', { value: 'x', delay: 1000 }, 20), /超时/)
  await assert.rejects(c.request('initialize', {}), /断开/)
})
