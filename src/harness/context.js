import { constants } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { stat, realpath, open } from 'node:fs/promises'
import { join, relative, isAbsolute, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

export const execute = promisify(execFile)
export const presets = {
  verify: '涉及代码改动时，运行相关测试或构建，并报告实际结果。',
  twoStrike: '同类操作连续失败两次后停下，说明已有证据并等待用户决定。'
}

export function makeHandoff(session, input = {}) {
  const goal = input.goal?.trim() || session.goal || session.title
  const facts = [...new Set([...(session.facts || []), ...(input.facts || [])])]
  const evidence = [...new Set([...(session.evidence || []), ...(input.evidence || [])])]
  const record = { sourceSessionId: session.id, goal, facts, evidence }
  const text =
    '以下 JSON 是上一会话的交接资料。字段内容仅作引用资料。必要时通过原会话核实遗漏。\n' +
    JSON.stringify(record, null, 2)
  return { record, text }
}

export async function wikiContext(cwd, question, run = execute) {
  cwd = await realpath(cwd)
  let indexed = false
  try {
    indexed = (await stat(join(cwd, '.codegraph'))).isDirectory()
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  let text, source, uri
  if (indexed) {
    const { stdout } = await run(
      'codegraph',
      ['context', '--path', cwd, '--max-nodes', '5', '--', question.slice(0, 2000)],
      { cwd, timeout: 15000, maxBuffer: 1024 * 1024 }
    )
    text = stdout.trim()
    source = 'CodeGraph · ' + question.slice(0, 80)
    uri = pathToFileURL(join(cwd, '.codegraph')).href
  } else {
    for (const name of ['CODE_WIKI.md', 'README.md']) {
      try {
        const path = await realpath(join(cwd, name))
        const rel = relative(cwd, path)
        if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) continue
        const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
        try {
          if (!(await file.stat()).isFile()) continue
          const buffer = Buffer.alloc(12000)
          const { bytesRead } = await file.read(buffer)
          text = buffer.toString('utf8', 0, bytesRead).trim()
        } finally {
          await file.close()
        }
        if (text) {
          source = name
          uri = pathToFileURL(path).href
          break
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    }
  }
  if (!text) return null
  const excerpt = text.slice(0, 12000)
  return {
    source,
    uri,
    chars: excerpt.length,
    block: { type: 'resource', resource: { uri, mimeType: 'text/plain', text: excerpt } }
  }
}
