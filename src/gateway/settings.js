import { homedir } from 'node:os'
import { join } from 'node:path'
import { access } from 'node:fs/promises'
import { execute, presets } from '../harness/context.js'

export const toolNames = ['batch_search', 'read_slices', 'quick_outline', 'apply_edits', 'run_checks']
export const defaults = {
  fast: true,
  tools: toolNames,
  wiki: true,
  threshold: null,
  rules: ['verify', 'twoStrike']
}
export function settings(base, patch = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('无效的 Harness 设置')
  for (const key of Object.keys(patch)) if (!Object.hasOwn(defaults, key)) throw new Error('未知设置 ' + key)
  const s = { ...base, ...patch }
  for (const k of ['fast', 'wiki']) if (typeof s[k] !== 'boolean') throw new Error('开关必须为布尔值')
  if (!Array.isArray(s.tools) || !s.tools.length || !s.tools.every((t) => toolNames.includes(t)))
    throw new Error('工具集合无效')
  if (!Array.isArray(s.rules) || !s.rules.every((t) => Object.hasOwn(presets, t)))
    throw new Error('规则预设无效')
  if (s.threshold !== null && !(Number.isFinite(s.threshold) && s.threshold > 0 && s.threshold <= 1))
    throw new Error('阈值必须在 0 至 1 之间')
  return s
}

export async function mcpServers(
  s,
  path = join(homedir(), '.gemini/config/plugins/agy-fast/dist/mcp-server.mjs')
) {
  if (!s.fast) return []
  try {
    await access(path)
  } catch {
    throw new Error('未找到 agy-fast。安装插件或关闭 agy-fast 后重试。')
  }
  return [
    {
      name: 'agy-fast',
      command: process.execPath,
      args: [path, '--tools', s.tools.join(',')],
      env: [{ name: 'AGY_FAST_AUTO_UPDATE', value: 'off' }]
    }
  ]
}

export async function fetchQuota(run = execute) {
  const { stdout } = await run('agy', ['--settings', '{"modelProvider":""}', 'usage', '--json'], {
    timeout: 30000,
    maxBuffer: 1024 * 1024
  })
  const { command } = JSON.parse(stdout)
  if (command?.name !== 'usage' || !Array.isArray(command.data?.groups)) throw new Error('额度响应格式无效')
  return command.data.groups.flatMap((g) =>
    g.buckets.map((b) => ({
      id: b.id,
      name: b.name || b.id,
      group: g.name,
      remaining:
        Number.isFinite(b.remaining_fraction) && b.remaining_fraction >= 0 && b.remaining_fraction <= 1
          ? b.remaining_fraction
          : null,
      resetTime: typeof b.reset_time === 'string' && Date.parse(b.reset_time) > 0 ? b.reset_time : null
    }))
  )
}
