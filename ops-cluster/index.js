/**
 * Ops Cluster plugin for DSH.
 *
 * Provides agent tools and loopback HTTP routes for our own GPU/RPC cluster:
 *  - cluster_health    : gateway /api/health + model list (read-only)
 *  - cluster_models    : list loaded models (read-only)
 *  - cluster_call      : call the cluster LLM (test prompt)
 *  - cluster_nodes     : read-only node inspection over SSH (vram/procs/logs)
 *  - cluster_exec      : run a command on a node (requires confirm=true)
 *
 * Credentials are read from a config file OUTSIDE the vault (so the key never
 * syncs to cloud). The config path is user-specific and configured locally.
 *
 * @module @local/ops-cluster
 */

import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const CONFIG_PATH = process.env.OPS_CLUSTER_CONFIG
  || 'C:\\Users\\RS\\opc-vault-backup\\cluster-plugin-config.json'

const ROUTE_STATUS = '/plugins/ops-cluster/status'
const ROUTE_HEALTH = '/plugins/ops-cluster/health'
const ROUTE_MODELS = '/plugins/ops-cluster/models'
const ROUTE_NODES = '/plugins/ops-cluster/nodes'
const ROUTE_EXEC = '/plugins/ops-cluster/exec'

// Commands that must never be allowed through cluster_exec, even with confirm.
const DENY_PATTERNS = [
  /\bpkill\b/i, /\bkill\s+-9\b/i, /\brm\s+-rf\b/i, /\bshutdown\b/i,
  /\breboot\b/i, /\bmkfs\b/i, /\bdd\s+if=/i, /\bformat\b/i,
  /\bstop-rpc\b/i, /\bkillall\b/i,
]

// ─── Config ────────────────────────────────────────────────────────────────────

async function loadConfig() {
  try {
    const raw = await readFile(CONFIG_PATH, 'utf8')
    return JSON.parse(raw)
  } catch (err) {
    return { __error: `无法读取集群配置 ${CONFIG_PATH}: ${err.message}` }
  }
}

function findNode(cfg, idOrHost) {
  if (!idOrHost) return null
  const lower = String(idOrHost).toLowerCase()
  return (cfg.nodes || []).find(n =>
    n.id.toLowerCase() === lower || n.host === idOrHost || n.label === idOrHost
  ) || null
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

function safe(value) {
  if (value === null || value === undefined) return value ?? null
  if (Array.isArray(value)) return value.map(item => safe(item))
  if (typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = safe(v)
    return out
  }
  return value
}

function renderAsText(_args, value) {
  if (value === null || value === undefined) return [{ type: 'text', text: '' }]
  if (typeof value === 'string') return [{ type: 'text', text: value }]
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

async function gatewayFetch(cfg, path, options = {}) {
  const base = (cfg.gateway || '').replace(/\/$/, '')
  const url = `${base}${path}`
  const headers = {
    'Authorization': `Bearer ${cfg.apiKey || ''}`,
    'Content-Type': 'application/json; charset=utf-8',
    ...(options.headers || {}),
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 60000)
  try {
    const resp = await fetch(url, { ...options, headers, signal: controller.signal })
    const text = await resp.text()
    let data
    try { data = text ? JSON.parse(text) : {} } catch { data = { raw: text } }
    return { ok: resp.ok, status: resp.status, data }
  } catch (err) {
    return { ok: false, status: 0, data: { error: err.message } }
  } finally {
    clearTimeout(timer)
  }
}

/** Run a local ssh command against a cluster node. Returns stdout/stderr. */
async function sshRun(cfg, node, remoteCommand, timeoutMs = 30000) {
  if (!cfg.sshBin || !cfg.sshKey) return { ok: false, error: 'SSH 未配置 (sshBin/sshKey)' }
  const args = [
    '-i', cfg.sshKey,
    '-o', 'BatchMode=yes',
    '-o', 'ConnectTimeout=8',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ConnectionAttempts=1',
    `${node.user}@${node.host}`,
    remoteCommand,
  ]
  try {
    const { stdout, stderr } = await execFileAsync(cfg.sshBin, args, {
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
    })
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') }
  } catch (err) {
    return {
      ok: false,
      error: err.message,
      stdout: String(err.stdout || ''),
      stderr: String(err.stderr || ''),
      code: err.code,
    }
  }
}

// ─── Shared operations (used by BOTH tools and HTTP routes) ───────────────────

async function getHealth(ctx) {
  const cfg = await loadConfig()
  if (cfg.__error) return safe({ error: cfg.__error })
  const h = await gatewayFetch(cfg, '/api/health', { timeoutMs: 15000 })
  const m = await gatewayFetch(cfg, '/api/llm/v1/models', { timeoutMs: 15000 })
  const modelIds = Array.isArray(m.data?.data) ? m.data.data.map(x => x.id) : []
  return safe({
    gateway: cfg.gateway,
    health: h.data,
    httpStatus: h.status,
    models: modelIds,
    checkedAt: new Date().toISOString(),
    error: h.ok ? null : (h.data.error || `HTTP ${h.status}`),
  })
}

async function getModels(ctx) {
  const cfg = await loadConfig()
  if (cfg.__error) return safe({ error: cfg.__error })
  const m = await gatewayFetch(cfg, '/api/llm/v1/models', { timeoutMs: 15000 })
  const models = Array.isArray(m.data?.data) ? m.data.data.map(x => ({
    id: x.id,
    params: x.meta?.n_params || null,
    context: x.meta?.n_ctx || null,
    size: x.meta?.size || null,
    quantization: x.meta?.ftype || null,
  })) : []
  return safe({ ok: m.ok, models, httpStatus: m.status })
}

async function callModel(ctx, args) {
  const cfg = await loadConfig()
  if (cfg.__error) return safe({ error: cfg.__error })
  if (!args.prompt) return safe({ error: '缺少 prompt' })
  const body = {
    model: args.model || 'auto',
    messages: [{ role: 'user', content: args.prompt }],
    max_tokens: args.maxTokens || 128,
    temperature: args.temperature ?? 0.6,
    stream: false,
  }
  const r = await gatewayFetch(cfg, '/api/llm/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify(body),
    timeoutMs: args.timeoutMs || 90000,
  })
  if (!r.ok) return safe({ error: r.data.error || `HTTP ${r.status}`, httpStatus: r.status })
  const choice = r.data?.choices?.[0]
  return safe({
    ok: true,
    model: r.data?.model || args.model,
    content: choice?.message?.content || '',
    usage: r.data?.usage || null,
    timings: r.data?.timings || null,
  })
}

/** Read-only node inspection. command is chosen from a fixed whitelist. */
async function inspectNodes(ctx, args) {
  const cfg = await loadConfig()
  if (cfg.__error) return safe({ error: cfg.__error })
  const node = findNode(cfg, args.node)
  if (!node) return safe({ error: `未知节点：${args.node}`, available: (cfg.nodes || []).map(n => n.id) })

  const checks = args.check || 'all'
  const scripts = []
  if (checks === 'all' || checks === 'vram') {
    scripts.push(node.os === 'windows'
      ? 'nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader'
      : 'nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader 2>/dev/null || echo NO_NVIDIA_SMI')
  }
  if (checks === 'all' || checks === 'procs') {
    scripts.push(node.os === 'windows'
      ? 'tasklist /FI "IMAGENAME eq python.exe" /FO CSV'
      : "ps -eo pid,comm,args --sort=-%mem | head -20")
  }
  if (checks === 'all' || checks === 'uptime') {
    scripts.push(node.os === 'windows'
      ? 'echo UPTIME; systeminfo | findstr /B /C:"System Boot Time"'
      : 'uptime; free -h | head -3; df -h / | tail -1')
  }
  const remoteCommand = scripts.join(' ; echo "=== SECTION ===" ; ')
  const r = await sshRun(cfg, node, remoteCommand, args.timeoutMs || 30000)
  return safe({
    ok: r.ok,
    node: node.id,
    host: node.host,
    check: checks,
    output: r.ok ? `${r.stdout}${r.stderr ? '\n[stderr] ' + r.stderr : ''}` : null,
    error: r.ok ? null : r.error,
    checkedAt: new Date().toISOString(),
  })
}

/** Run an arbitrary command with a confirm gate and a deny-list. */
async function execOnNode(ctx, args) {
  const cfg = await loadConfig()
  if (cfg.__error) return safe({ error: cfg.__error })
  const node = findNode(cfg, args.node)
  if (!node) return safe({ error: `未知节点：${args.node}`, available: (cfg.nodes || []).map(n => n.id) })
  if (!args.command) return safe({ error: '缺少 command' })
  if (args.confirm !== true) {
    return safe({
      status: 'refused',
      error: '需要 confirm=true 才会执行命令。',
      preview: { node: node.id, command: args.command },
    })
  }
  const denied = DENY_PATTERNS.find(re => re.test(args.command))
  if (denied) {
    return safe({ status: 'denied', error: `命令命中禁止模式，已拒绝：${denied}` })
  }
  const r = await sshRun(cfg, node, args.command, args.timeoutMs || 30000)
  return safe({
    ok: r.ok,
    node: node.id,
    host: node.host,
    command: args.command,
    output: r.ok ? `${r.stdout}${r.stderr ? '\n[stderr] ' + r.stderr : ''}` : null,
    error: r.ok ? null : r.error,
    executedAt: new Date().toISOString(),
  })
}

async function getStatus(ctx) {
  const cfg = await loadConfig()
  if (cfg.__error) return safe({ error: cfg.__error })
  return safe({
    gateway: cfg.gateway,
    nodeCount: (cfg.nodes || []).length,
    nodes: (cfg.nodes || []).map(n => ({ id: n.id, label: n.label, host: n.host, os: n.os })),
    sshConfigured: Boolean(cfg.sshBin && cfg.sshKey),
    configPath: CONFIG_PATH,
  })
}

// ─── HTTP routes for the Settings panel ───────────────────────────────────────

function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

function loopbackAllowed(req) {
  const addr = req.socket?.localAddress
  const isLoop = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
  if (!isLoop) return false
  const origin = req.headers.origin
  if (origin) {
    try {
      const u = new URL(origin)
      if (!/^https?:$/.test(u.protocol)) return false
      if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(u.hostname)) return false
    } catch { return false }
  }
  return true
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw) return {}
  try { return JSON.parse(raw) } catch { return {} }
}

function registerRoutes(ctx) {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => {
      const disposers = []
      const routes = [
        ['GET', ROUTE_STATUS, () => getStatus(ctx)],
        ['GET', ROUTE_HEALTH, () => getHealth(ctx)],
        ['GET', ROUTE_MODELS, () => getModels(ctx)],
        ['POST', ROUTE_NODES, (body) => inspectNodes(ctx, body)],
        ['POST', ROUTE_EXEC, (body) => execOnNode(ctx, body)],
      ]
      for (const [method, path, handler] of routes) {
        disposers.push(webCtx.webServer.register({
          kind: 'exact', path,
          handler: async (req, res) => {
            if (req.method !== method) return json(res, 405, { error: 'method not allowed' })
            if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
            try {
              const body = method === 'POST' ? await readBody(req) : {}
              return json(res, 200, await handler(body))
            } catch (err) {
              return json(res, 500, { error: err.message })
            }
          },
        }))
      }
      return () => { for (const d of disposers) d() }
    })
  })
}

// ─── Plugin entry ──────────────────────────────────────────────────────────────

export function apply(ctx) {
  ctx.tools.register({
    name: 'cluster_health',
    description: '检查集群网关健康状态与已加载模型（只读）。返回 llm/sensenova/comfy/rpc/vram 状态和模型列表。',
    parameters: { type: 'object', properties: {}, required: [] },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return getHealth(ctx) },
  })

  ctx.tools.register({
    name: 'cluster_models',
    description: '列出集群当前加载的 LLM 模型及其参数量、上下文、量化信息（只读）。',
    parameters: { type: 'object', properties: {}, required: [] },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return getModels(ctx) },
  })

  ctx.tools.register({
    name: 'cluster_call',
    description: '向集群 LLM 发送一个测试 prompt 并返回回复（用于验证模型可用性）。',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '测试提示词' },
        model: { type: 'string', description: '模型 ID，默认 auto。可用 cluster_models 查询。' },
        maxTokens: { type: 'number', description: '最大输出 token，默认 128' },
        timeoutMs: { type: 'number', description: '超时毫秒，默认 90000' },
      },
      required: ['prompt'],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return callModel(ctx, args) },
  })

  ctx.tools.register({
    name: 'cluster_nodes',
    description: '通过 SSH 对集群节点做只读巡检（显存/进程/运行时间），不执行任何修改操作。',
    parameters: {
      type: 'object',
      properties: {
        node: { type: 'string', description: '节点 ID：node1/node2/node3/node4' },
        check: { type: 'string', enum: ['all', 'vram', 'procs', 'uptime'], description: '巡检项，默认 all' },
        timeoutMs: { type: 'number', description: '超时毫秒，默认 30000' },
      },
      required: ['node'],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return inspectNodes(ctx, args) },
  })

  ctx.tools.register({
    name: 'cluster_exec',
    description: '在集群节点执行命令（写操作）。必须 confirm=true 才执行；危险命令（pkill/kill -9/rm -rf/reboot/stop-rpc 等）会被拒绝。用于启停服务等受控运维，请谨慎。',
    parameters: {
      type: 'object',
      properties: {
        node: { type: 'string', description: '节点 ID：node1/node2/node3/node4' },
        command: { type: 'string', description: '要执行的命令' },
        confirm: { type: 'boolean', description: '必须显式设为 true 才会执行' },
        timeoutMs: { type: 'number', description: '超时毫秒，默认 30000' },
      },
      required: ['node', 'command', 'confirm'],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return execOnNode(ctx, args) },
  })

  registerRoutes(ctx)
}
