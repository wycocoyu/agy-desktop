import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export class Store {
  constructor(dir) {
    this.data = { workspaces: [], sessions: [], jobs: [] }
    if (!dir) return
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(dir, 'gateway.db'))
    try {
      // Keep one owner for this state directory, including when a second port is chosen.
      this.db.exec(
        'PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, data TEXT NOT NULL); COMMIT'
      )
      const row = this.db.prepare('SELECT data FROM state WHERE id=1').get()
      if (row) this.data = JSON.parse(row.data)
      for (const job of this.data.jobs) {
        if (!['queued', 'running'].includes(job.status)) continue
        job.status = 'interrupted'
        job.error = '网关已重启，请核对会话后再提交'
      }
      for (const s of this.data.sessions) {
        s.busy = false
        s.currentJob = null
      }
      this.write = this.db.prepare('INSERT OR REPLACE INTO state (id,data) VALUES (1,?)')
      this.save()
    } catch (error) {
      this.db.close()
      throw error
    }
  }
  save() {
    this.write?.run(JSON.stringify(this.data))
  }
  close() {
    this.db?.close()
    this.db = null
  }
}
