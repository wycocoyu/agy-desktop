import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
const lines = createInterface({ input: process.stdin })
const write = (frame) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...frame }) + '\n')
let session,
  config,
  model = 'neon',
  active,
  permit = 5000
const options = () => [
  {
    id: 'model',
    currentValue: model,
    options: [
      { value: 'neon', name: 'Neon' },
      { value: 'carbon', name: 'Carbon' }
    ]
  }
]
const notify = (kind, data) =>
  write({
    method: 'session/update',
    params: { sessionId: session, update: { sessionUpdate: kind, ...data } }
  })
const chunk = (kind, text) => notify(kind, { content: { type: 'text', text } })
function finish(text, reason = 'end_turn') {
  if (!active) return
  if (text) chunk('agent_message_chunk', text)
  notify('usage_update', { used: 80, size: 100 })
  write({
    id: active.id,
    result: {
      stopReason: reason,
      usage: {
        inputTokens: 20,
        cachedReadTokens: 70,
        cachedWriteTokens: 0,
        outputTokens: 10,
        thoughtTokens: 2,
        totalTokens: 100
      }
    }
  })
  active = null
}
lines.on('line', (line) => {
  const { id, method, params: p, result } = JSON.parse(line)
  const send = (result) => write({ id, result })
  if (method === 'initialize')
    return send({
      protocolVersion: 1,
      agentCapabilities: {
        promptCapabilities: { embeddedContext: true },
        _meta: { antigravity: { systemPrompt: { append: true } } }
      }
    })
  if (['session/new', 'session/resume', 'session/fork', 'session/load'].includes(method)) {
    session = ['session/new', 'session/fork'].includes(method) ? randomUUID() : p.sessionId
    config = p
    if (method === 'session/load') {
      chunk('user_message_chunk', 'loaded question')
      chunk('agent_message_chunk', 'loaded reply')
    }
    return send({ sessionId: session, configOptions: options() })
  }
  if (method === 'session/set_config_option') {
    model = p.value
    return send({ configOptions: options() })
  }
  if (method === 'session/cancel') return finish('', 'cancelled')
  if (method === 'session/prompt') {
    if (active) return write({ id, error: { code: -1, message: 'overlapping prompt' } })
    active = { id }
    const text = p.prompt[0].text
    if (text === 'crash') return process.exit(12)
    if (text === 'wait') return
    if (text === 'tool' || text.startsWith('mcp_agy-fast_')) {
      const title = text === 'tool' ? 'Read fixture' : 'Run ' + text
      notify('tool_call', { toolCallId: 'tc', title, status: 'pending' })
      return write({
        id: ++permit,
        method: 'session/request_permission',
        params: {
          sessionId: session,
          toolCall: { toolCallId: 'tc', title, rawInput: { file: 'fixture' } },
          options: [
            { kind: 'allow_once', optionId: 'once', name: 'once' },
            { kind: 'allow_always', optionId: 'always', name: 'always' }
          ]
        }
      })
    }
    chunk('agent_thought_chunk', 'fixture trace')
    setTimeout(
      () =>
        finish(text === 'inspect' ? JSON.stringify({ model, config, blocks: p.prompt }) : 'reply ' + text),
      15
    )
  } else if (result && id === permit) {
    const allowed = result.outcome.optionId === 'once'
    notify('tool_call_update', { toolCallId: 'tc', status: allowed ? 'completed' : 'failed' })
    finish(allowed ? 'allowed' : 'denied')
  } else if (method === 'fixture/invalid') process.stdout.write('invalid json\n')
  else if (method === 'fixture/fragment') {
    const msg = JSON.stringify({ jsonrpc: '2.0', id, result: '你好' }) + '\n'
    const buf = Buffer.from(msg),
      cut = buf.indexOf(Buffer.from('你')) + 1
    process.stdout.write(buf.subarray(0, cut))
    setTimeout(() => process.stdout.write(buf.subarray(cut)), 5)
  } else if (method === 'fixture/echo') setTimeout(() => send(p.value), p.delay)
  else if (method) write({ id, error: { code: -32601, message: 'unknown' } })
})
