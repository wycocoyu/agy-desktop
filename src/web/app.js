import { percent } from './format.js'

const $ = (id) => document.getElementById(id)
const el = (tag, text, cls) => {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (cls) node.className = cls
  return node
}
function button(label, fn, cls) {
  const b = el('button', label, cls)
  b.type = 'button'
  b.onclick = () => act(fn)
  return b
}
let data,
  workspace = localStorage.getItem('workspace'),
  selected = localStorage.getItem('session')
const initial = { fast: true, wiki: true, threshold: null }
let busy = 0,
  alertTimer,
  reading = false,
  again = false,
  rendered = '',
  pendingMessage
const session = () => data?.sessions.find((s) => s.id === selected)
function errorNotice(text) {
  $('alert').textContent = text
  $('alert').hidden = false
  clearTimeout(alertTimer)
  alertTimer = setTimeout(() => ($('alert').hidden = true), 6500)
}
async function api(path, body) {
  const res = await fetch(
    '/api/' + path,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  )
  const value = await res.json()
  if (!res.ok) throw new Error(value.error || res.statusText)
  return value
}
async function refresh() {
  if (reading) {
    again = true
    return
  }
  reading = true
  try {
    do {
      again = false
      data = await api('state')
      render()
    } while (again)
  } catch (error) {
    errorNotice(error.message)
  } finally {
    reading = false
  }
}
async function act(fn) {
  busy++
  if (data) render()
  try {
    await fn()
  } catch (error) {
    errorNotice(error.message)
  } finally {
    busy--
    await refresh()
  }
}
function choose(id) {
  selected = id
  localStorage.setItem('session', id || '')
  rendered = ''
}
function options(node, items, value) {
  const key = JSON.stringify(items)
  if (node.dataset.options !== key) {
    node.replaceChildren(...items.map(([v, t]) => new Option(t, v)))
    node.dataset.options = key
  }
  node.value = value || ''
}
function paintThread(s) {
  const thread = $('thread')
  const key = JSON.stringify([s?.id, s?.messages])
  if (rendered === key) return
  const pinned = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 70 || !rendered
  rendered = key
  const expanded = new Set([...thread.querySelectorAll('details[open]')].map((n) => n.dataset.idx))
  const nodes = (s?.messages || []).map((m, i) => {
    if (m.kind === 'thought') {
      const d = el('details', null, 'msg')
      d.dataset.idx = String(i)
      d.open = expanded.has(String(i))
      d.append(el('summary', '思考过程'), el('pre', m.text))
      return d
    }
    let text = m.text
    if (m.kind === 'context') text = '已注入 · ' + m.text + ' · ' + m.chars + ' 字符'
    if (m.kind === 'tool') text = (m.text || '工具调用') + ' · ' + (m.status || '等待')
    return el('div', text, 'msg ' + m.kind)
  })
  if (!nodes.length) {
    const empty = el('div', null, 'empty')
    empty.append(el('i', '◢'), el('h2', s ? '发送第一条消息' : '开始一个新会话'))
    if (!s) empty.append(button('新建会话', createSession))
    nodes.push(empty)
  }
  thread.replaceChildren(...nodes)
  if (pinned) thread.scrollTop = thread.scrollHeight
}
const fmt = (n) => (n == null ? '—' : n.toLocaleString('zh-CN', { maximumFractionDigits: 1 }))
function render() {
  if (!data) return
  if (!data.workspaces.some((w) => w.id === workspace)) workspace = data.workspaces[0]?.id
  const sessions = data.sessions.filter((s) => s.workspaceId === workspace)
  if (!sessions.some((s) => s.id === selected)) choose(sessions.at(-1)?.id)
  const s = session(),
    ws = data.workspaces.find((w) => w.id === workspace)
  options(
    $('workspace'),
    data.workspaces.map((w) => [w.id, w.name]),
    workspace
  )
  $('workspace').title = ws?.cwd || ''
  $('session-count').textContent = sessions.length
  $('sessions').replaceChildren(
    ...sessions.toReversed().map((item) => {
      const b = button(
        '',
        () => {
          choose(item.id)
          render()
        },
        'session' + (item.id === selected ? ' current' : '')
      )
      b.append(el('b', item.title))
      if (item.parentId)
        b.append(
          el(
            'small',
            (item.relation === 'fork' ? '分支' : '接力') +
              ' ← ' +
              (data.sessions.find((x) => x.id === item.parentId)?.title || item.parentId)
          )
        )
      return b
    })
  )
  $('project-label').textContent = ws?.name || '工作区'
  $('title').textContent = s?.title || '对话'
  for (const id of ['resume', 'load', 'fork', 'handoff', 'model']) $(id).disabled = !s || !!s.busy || busy > 0
  $('new').disabled = busy > 0
  $('follow').hidden = !s?.successorId
  $('send').disabled = !s || !!s.successorId || busy > 0
  $('cancel').hidden = !s?.busy
  $('activity').textContent = busy ? '正在处理…' : s?.busy ? '正在执行，可将下一条消息加入队列' : '准备就绪'
  paintThread(s)
  $('approvals').replaceChildren(
    ...data.permissions
      .filter((p) => p.sessionId === selected)
      .map((p) => {
        const card = el('div', null, 'approval')
        card.append(el('strong', '审批 · ' + p.title), el('pre', p.input))
        const actions = el('div', null, 'actions')
        for (const o of p.options.filter((o) => o.kind === 'allow_once'))
          actions.append(
            button('仅允许一次', () => api('permissions/' + p.id, { optionId: o.optionId }), 'primary')
          )
        actions.append(button('拒绝', () => api('permissions/' + p.id, { optionId: null })))
        card.append(actions)
        return card
      })
  )
  options($('model'), s?.models?.map((o) => [o.value, o.name]) || [['', '—']], s?.model)
  const m = s?.metrics,
    c = m?.context,
    t = m?.last
  const ratio = c?.used != null && c.size ? (c.used / c.size) * 100 : null
  $('ratio').textContent = ratio == null ? '—' : fmt(ratio) + '%'
  $('water').value = ratio ?? 0
  $('water-label').textContent = fmt(c?.used) + ' / ' + fmt(c?.size) + ' tokens'
  const rows = [
    ['输入', t?.inputTokens],
    ['输出', t?.outputTokens],
    ['其中思考', t?.thoughtTokens],
    ['缓存读取 / 写入', fmt(t?.cachedReadTokens) + ' / ' + fmt(t?.cachedWriteTokens)],
    ['Token 总数', t?.totalTokens],
    ['缓存命中率', percent(t?.cacheRatio)],
    ['端到端速度', t?.tokensPerSecond == null ? '—' : fmt(t.tokensPerSecond) + ' tok/s']
  ]
  $('tokens').replaceChildren(
    ...rows.flatMap(([k, v]) => [el('dt', k), el('dd', typeof v === 'string' ? v : fmt(v))])
  )
  for (const k of ['fast', 'wiki']) {
    $(k).checked = (s?.settings || initial)[k]
    $(k).disabled = !!s?.busy || busy > 0
  }
  $('threshold').value = String((s?.settings || initial).threshold || '')
  $('threshold').disabled = !!s?.busy || busy > 0
  $('quota-data').replaceChildren(
    ...(data.quota.buckets?.map((b) => {
      const row = el('div', null, 'quota-row')
      row.append(el('span', b.id + '　' + percent(b.remaining)))
      row.append(el('small', b.resetTime ? '重置 ' + new Date(b.resetTime).toLocaleString() : '重置时间未知'))
      return row
    }) || [el('small', data.quota.error || '尚未查询')])
  )
}
async function createSession() {
  const s = await api('sessions', { workspaceId: workspace, settings: session()?.settings || initial })
  choose(s.id)
}
const action = (name, body = {}) => api('sessions/' + selected + '/' + name, body)
$('new').onclick = () => act(createSession)
$('follow').onclick = () => {
  choose(session().successorId)
  render()
}
$('add').onclick = () => $('project-dialog').showModal()
$('workspace').onchange = (e) => {
  workspace = e.target.value
  localStorage.setItem('workspace', workspace)
  choose(null)
  render()
}
$('project-form').onsubmit = (e) => {
  e.preventDefault()
  act(async () => {
    const w = await api('workspaces', { path: $('project-path').value.trim() })
    workspace = w.id
    localStorage.setItem('workspace', workspace)
    choose(null)
    $('project-dialog').close()
  })
}
for (const b of document.querySelectorAll('[data-dismiss]')) b.onclick = () => b.closest('dialog').close()
for (const k of ['fork', 'resume', 'load']) $(k).onclick = () => act(async () => choose((await action(k)).id))
$('model').onchange = (e) => {
  const value = e.target.value
  act(() => action('model', { value }))
}
for (const k of ['fast', 'wiki'])
  $(k).onchange = (e) => {
    const value = e.target.checked
    if (session()) act(() => action('settings', { [k]: value }))
    else initial[k] = value
  }
$('threshold').onchange = (e) => {
  const threshold = Number(e.target.value) || null
  if (session()) act(() => action('settings', { threshold }))
  else initial.threshold = threshold
}
$('quota').onclick = () => act(() => api('quota', {}))
$('cancel').onclick = () => act(() => action('cancel'))
$('handoff').onclick = () => {
  const s = session()
  $('goal').value = s.goal || s.title
  $('facts').value = s.facts.join('\n')
  $('evidence').value = s.evidence.join('\n')
  $('handoff-dialog').showModal()
}
$('handoff-form').onsubmit = (e) => {
  e.preventDefault()
  act(async () => {
    const lines = (id) =>
      $(id)
        .value.split('\n')
        .map((v) => v.trim())
        .filter(Boolean)
    choose(
      (await action('compact', { goal: $('goal').value, facts: lines('facts'), evidence: lines('evidence') }))
        .id
    )
    $('handoff-dialog').close()
  })
}
$('composer').onsubmit = (e) => {
  e.preventDefault()
  const text = $('prompt').value.trim()
  if (!selected || session()?.successorId || !text || busy) return
  if (pendingMessage?.text !== text || pendingMessage?.session !== selected)
    pendingMessage = { text, session: selected, eventId: crypto.randomUUID() }
  act(async () => {
    await action('prompt', pendingMessage)
    if ($('prompt').value.trim() === text) $('prompt').value = ''
    pendingMessage = null
  })
}
$('prompt').onkeydown = (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('composer').requestSubmit()
}
const feed = new EventSource('/api/events')
feed.onmessage = () => {
  $('connection').textContent = '本机已连接'
  $('lamp').className = 'online'
  refresh()
}
feed.onerror = () => {
  $('connection').textContent = '正在重连'
  $('lamp').className = ''
}
refresh()
