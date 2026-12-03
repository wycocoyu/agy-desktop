import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Store } from './gateway/store.js'
import { Pool } from './gateway/pool.js'
import { fetchQuota } from './gateway/settings.js'
import { Inbox, localAdapter } from './bot/inbox.js'

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/format.js', ['format.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']]
])
const browserAdapter = { ...localAdapter, name: 'console' }

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new Error('需要 application/json')
  const chunks = []
  let bytes = 0
  for await (const part of req) {
    bytes += part.length
    if (bytes > 128 * 1024) throw new Error('请求过大')
    chunks.push(part)
  }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('需要 JSON 对象')
  return body
}

export async function createGateway({
  dir = join(homedir(), '.local/share/agy-desktop'),
  cwd = process.cwd(),
  poolOptions,
  quotaReader = fetchQuota,
  quotaInterval = 300000
} = {}) {
  const store = new Store(dir)
  const pool = new Pool(store, poolOptions)
  try {
    await pool.workspace(cwd)
  } catch (error) {
    store.close()
    throw error
  }
  const inbox = new Inbox(pool)
  const streams = new Set()
  let quota = { buckets: null, checkedAt: null, error: null },
    refreshing
  function refresh() {
    if (!refreshing)
      refreshing = (async () => {
        try {
          quota = { buckets: await quotaReader(), checkedAt: new Date().toISOString(), error: null }
        } catch (error) {
          quota = {
            buckets: null,
            checkedAt: new Date().toISOString(),
            error: String(error.message).split('\n').filter(Boolean).at(-1)?.slice(0, 250)
          }
        }
        pool.changed()
        return quota
      })().finally(() => {
        refreshing = undefined
      })
    return refreshing
  }
  let notify
  pool.on('change', () => {
    if (!notify)
      notify = setTimeout(() => {
        notify = null
        for (const stream of streams) stream.write('data: changed\n\n')
      }, 30)
  })
  const interval = quotaInterval > 0 ? setInterval(refresh, quotaInterval).unref() : null
  const server = createServer(async (req, res) => {
    const json = (status, data) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      })
      res.end(JSON.stringify(data))
    }
    try {
      const host = req.headers.host || ''
      if (
        !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)
      )
        return json(403, { error: '仅允许本机同源访问' })
      const path = new URL(req.url, 'http://' + host).pathname
      res.setHeader('X-Content-Type-Options', 'nosniff')
      if (req.method === 'GET') {
        if (assets.has(path)) {
          const [file, type] = assets.get(path)
          const content = await readFile(new URL('./web/' + file, import.meta.url))
          res.writeHead(200, {
            'Content-Type': type + '; charset=utf-8',
            'Cache-Control': 'no-cache',
            'Content-Security-Policy':
              "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
          })
          return res.end(content)
        }
        if (path === '/health' || path === '/api/health')
          return json(200, { ok: true, service: 'agy-desktop' })
        if (path === '/api/state')
          return json(200, {
            ...store.data,
            quota,
            permissions: [...pool.approvals.values()].map((p) => p.view)
          })
        if (path === '/api/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive'
          })
          streams.add(res)
          res.write('retry: 1500\ndata: connected\n\n')
          res.on('close', () => streams.delete(res))
          return
        }
        if (path.startsWith('/api/jobs/')) {
          const job = inbox.progress(path.slice('/api/jobs/'.length))
          return job ? json(200, job) : json(404, { error: '任务不存在' })
        }
      }
      if (req.method === 'POST') {
        const body = await readBody(req)
        if (path === '/api/workspaces') return json(201, await pool.workspace(body.path))
        if (path === '/api/sessions') return json(201, await pool.create(body.workspaceId, body.settings))
        if (path === '/api/quota') return json(200, await refresh())
        if (path === '/api/bot/events') return json(202, inbox.accept(localAdapter, body))
        const permit = path.match(/^\/api\/permissions\/([^/]+)$/)
        if (permit) {
          pool.decide(permit[1], body.optionId)
          return json(200, { ok: true })
        }
        const route = path.match(
          /^\/api\/sessions\/([^/]+)\/(prompt|cancel|resume|load|fork|model|settings|compact)$/
        )
        if (route) {
          const [, id, action] = route
          if (action === 'prompt') return json(202, inbox.accept(browserAdapter, { ...body, sessionId: id }))
          if (action === 'cancel') {
            pool.cancel(id)
            return json(200, { ok: true })
          }
          return json(200, await pool.action(id, action, body))
        }
      }
      json(404, { error: '接口不存在' })
    } catch (error) {
      json(400, { error: error.message })
    }
  })
  let closing = false
  return {
    server,
    pool,
    inbox,
    refresh,
    async close() {
      if (closing) return
      closing = true
      clearInterval(interval)
      for (const stream of streams) stream.end()
      pool.close()
      await Promise.allSettled(inbox.pending)
      await new Promise((resolve) => server.close(resolve))
      clearTimeout(notify)
      store.close()
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = await createGateway({
    dir: process.env.AGY_DESKTOP_DATA,
    cwd: process.env.AGY_WORKSPACE || process.cwd()
  })
  const port = Number(process.env.PORT || 4780)
  app.server.listen(port, '127.0.0.1', () => {
    console.log('AGY Desktop http://127.0.0.1:' + app.server.address().port)
    void app.refresh()
  })
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.once(sig, async () => {
      await app.close()
    })
}
