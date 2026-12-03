import { randomUUID } from 'node:crypto'

// Platform adapters normalize incoming messages. The local HTTP adapter already uses this shape.
export const localAdapter = { name: 'webhook', normalize: (body) => body }

export class Inbox {
  constructor(pool) {
    this.pool = pool
    this.jobs = pool.store.data.jobs
    this.pending = new Set()
  }

  accept(adapter, payload) {
    const { eventId, sessionId, text } = adapter.normalize(payload)
    if (typeof eventId !== 'string' || !eventId.trim() || eventId.length > 256)
      throw new Error('缺少有效 eventId')
    if (typeof text !== 'string' || !text.trim() || text.length > 60000)
      throw new Error('消息需为 1 至 60000 个字符')
    this.pool.session(sessionId)
    const existing = this.jobs.find((j) => j.source === adapter.name && j.eventId === eventId)
    if (existing) {
      if (existing.sessionId !== sessionId || existing.text !== text)
        throw new Error('事件 ID 已被其他消息使用')
      return existing
    }
    const job = {
      id: randomUUID(),
      eventId,
      source: adapter.name,
      sessionId,
      text,
      status: 'queued',
      createdAt: new Date().toISOString()
    }
    this.jobs.push(job)
    this.pool.changed(true)
    const work = this.pool
      .prompt(sessionId, text, job.id, (activeId) => {
        job.activeId = activeId
        job.status = 'running'
        this.pool.changed(true)
      })
      .then(
        (result) => {
          job.result = result
          if (result.stopReason === 'cancelled') job.status = 'cancelled'
          else if (result.stopReason !== 'end_turn' || result.tools?.some((t) => t.status !== 'completed'))
            job.status = 'partial'
          else job.status = 'done'
        },
        (error) => {
          job.error = error.message
          job.status = 'failed'
        }
      )
      .finally(() => this.pool.changed(true))
    this.pending.add(work)
    work.then(
      () => this.pending.delete(work),
      () => this.pending.delete(work)
    )
    return job
  }

  progress(id) {
    const job = this.jobs.find((j) => j.id === id)
    if (!job) return null
    if (job.status !== 'running') return job
    const session = this.pool.session(job.activeId)
    const lastUser = session.messages.findLastIndex((m) => m.kind === 'user')
    return {
      ...job,
      progress: session.messages.slice(lastUser + 1).filter((m) => m.kind !== 'thought'),
      permissions: [...this.pool.approvals.values()]
        .filter((p) => p.view.sessionId === session.id)
        .map((p) => p.view)
    }
  }
}
