/**
 * Tencent Lighthouse plugin for DSH.
 *
 * Provides:
 *  - Authorization flow: scan QR / enter code on Tencent Cloud to obtain temporary credentials
 *  - TC3-HMAC-SHA256 signing using node:crypto only (no external dependencies)
 *  - Agent tools: lighthouse_auth, lighthouse_instances, lighthouse_exec,
 *    lighthouse_firewall, lighthouse_monitor
 *  - Read-only HTTP routes backing the Settings page client half
 *
 * @module @local/tencent-lighthouse
 */

import { createHmac, createHash } from 'node:crypto'

// ─── Constants ──────────────────────────────────────────────────────────────────

const CRED_KEY = 'tencent-lighthouse/default'
const API_VERSION_LH = '2020-03-24'
const API_VERSION_TAT = '2020-10-28'
const API_VERSION_STS = '2018-08-13'
const SERVICE_LH = 'lighthouse'
const SERVICE_TAT = 'tat'
const SERVICE_STS = 'sts'
const LH_ENDPOINT = 'lighthouse.tencentcloudapi.com'
const TAT_ENDPOINT = 'tat.tencentcloudapi.com'
const STS_ENDPOINT = 'sts.tencentcloudapi.com'
const ALGORITHM = 'TC3-HMAC-SHA256'

const ROUTE_STATUS = '/plugins/tencent-lighthouse/status'
const ROUTE_AUTH = '/plugins/tencent-lighthouse/auth'
const ROUTE_INSTANCES = '/plugins/tencent-lighthouse/instances'
const ROUTE_EXEC = '/plugins/tencent-lighthouse/exec'
const ROUTE_EXEC_RESULT = '/plugins/tencent-lighthouse/exec-result'
const ROUTE_DISCONNECT = '/plugins/tencent-lighthouse/disconnect'
const ROUTE_HEALTH = '/plugins/tencent-lighthouse/health'
const ROUTE_REBOOT = '/plugins/tencent-lighthouse/reboot'
const ROUTE_SCHEDULE = '/plugins/tencent-lighthouse/schedule'
const ROUTE_SCHEDULE_SET = '/plugins/tencent-lighthouse/schedule-set'
const INSPECT_TASK_TITLE = '服务器健康巡检与自愈'

// ─── TC3-HMAC-SHA256 Signing ────────────────────────────────────────────────────

function tc3Sign(opts) {
  const {
    secretId, secretKey, token,
    service, action, version, region,
    payload,
    endpoint = `${service}.tencentcloudapi.com`,
    timestamp = Math.floor(Date.now() / 1000),
  } = opts

  const payloadJson = JSON.stringify(payload)
  const contentType = 'application/json; charset=utf-8'
  const canonicalUri = '/'
  const canonicalQueryString = ''

  const hashedPayload = createHash('sha256').update(payloadJson).digest('hex')

  const canonicalHeaders = [
    `content-type:${contentType}`,
    `host:${endpoint}`,
    `x-tc-action:${action.toLowerCase()}`,
  ].join('\n')

  const signedHeaders = 'content-type;host;x-tc-action'

  const canonicalRequest = [
    'POST',
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    '',
    signedHeaders,
    hashedPayload,
  ].join('\n')

  const date = new Date(timestamp * 1000).toISOString().slice(0, 10)
  const credentialScope = `${date}/${service}/tc3_request`
  const hashedCanonicalRequest = createHash('sha256').update(canonicalRequest).digest('hex')

  const stringToSign = [
    ALGORITHM,
    String(timestamp),
    credentialScope,
    hashedCanonicalRequest,
  ].join('\n')

  const kDate = createHmac('sha256', `TC3${secretKey}`).update(date).digest()
  const kService = createHmac('sha256', kDate).update(service).digest()
  const kSigning = createHmac('sha256', kService).update('tc3_request').digest()
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')

  const authorization = [
    `${ALGORITHM} Credential=${secretId}/${credentialScope}`,
    `SignedHeaders=${signedHeaders}`,
    `Signature=${signature}`,
  ].join(', ')

  const headers = {
    'Content-Type': contentType,
    'Host': endpoint,
    'X-TC-Action': action,
    'X-TC-Version': version,
    'X-TC-Timestamp': String(timestamp),
    'X-TC-Region': region,
    'Authorization': authorization,
  }

  if (token) {
    headers['X-TC-Token'] = token
  }

  return { headers, body: payloadJson }
}

async function tc3Request(opts) {
  const { headers, body } = tc3Sign(opts)
  const endpoint = opts.endpoint || `${opts.service}.tencentcloudapi.com`
  const url = `https://${endpoint}`

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body,
  })

  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(`HTTP ${response.status}: ${text}`)
  }

  return response.json()
}

// ─── Credential helpers ──────────────────────────────────────────────────────────

async function loadCredentials(ctx) {
  const record = await ctx.credentials.readRecord(CRED_KEY)
  if (record === undefined || record.kind !== 'grant') return null
  const p = record.payload
  if (!p || !p.secretId || !p.secretKey) return null
  return p
}

async function saveCredentials(ctx, creds) {
  await ctx.credentials.modifyRecord(CRED_KEY, () => ({
    kind: 'grant',
    payload: {
      secretId: creds.secretId,
      secretKey: creds.secretKey,
      token: creds.token || '',
      expiration: creds.expiration || '',
      obtainedAt: new Date().toISOString(),
    },
  }))
}

// ─── Authorization Flow ─────────────────────────────────────────────────────────

async function runDeviceCodeFlow(ctx, session) {
  const AUTHORIZE_URL = 'https://cloud.tencent.com/authorize'
  const TOKEN_URL = 'https://cloud.tencent.com/token'

  let deviceCodeData
  try {
    const resp = await fetch('https://cloud.tencent.com/oauth/device/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: 'lighthouse-dsh-plugin', scope: 'lighthouse' }),
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    deviceCodeData = await resp.json()
  } catch {
    return await runManualCredentialFlow(ctx, session)
  }

  const { device_code, user_code, verification_uri, expires_in, interval } = deviceCodeData

  if (!device_code || !user_code || !verification_uri) {
    return await runManualCredentialFlow(ctx, session)
  }

  session.notify({
    message: '请在浏览器中打开以下链接，输入授权码完成腾讯云授权：',
    url: verification_uri,
    code: user_code,
  })

  const maxWait = (expires_in || 300) * 1000
  const pollInterval = (interval || 5) * 1000
  const deadline = Date.now() + maxWait
  const signal = session.signal

  while (Date.now() < deadline) {
    if (signal.aborted) {
      session.notify({ message: '授权已取消。' })
      return
    }

    await sleep(pollInterval)

    let tokenData
    try {
      const resp = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          device_code,
          client_id: 'lighthouse-dsh-plugin',
        }),
      })
      tokenData = await resp.json()
    } catch { continue }

    if (tokenData.access_token) {
      session.notify({ message: '授权成功！正在保存凭证…' })
      await session.commit({ kind: 'grant', payload: {
        secretId: tokenData.access_token || '',
        secretKey: tokenData.access_token_secret || '',
        token: tokenData.security_token || '',
        expiration: tokenData.expiration || '',
        obtainedAt: new Date().toISOString(),
      }})
      session.notify({ message: '凭证已保存，可以开始管理你的服务器了！' })
      return
    }

    if (tokenData.error === 'expired_token') {
      session.notify({ message: '授权码已过期，请重新发起授权。' })
      return
    }
    if (tokenData.error === 'access_denied') {
      session.notify({ message: '授权被拒绝。' })
      return
    }
  }

  session.notify({ message: '授权超时，请重新发起授权。' })
}

async function runManualCredentialFlow(ctx, session) {
  const promptValue = (result) => {
    if (result === null || result === undefined) return ''
    if (typeof result === 'string') return result
    if (typeof result === 'object' && 'value' in result) return result.value || ''
    return String(result)
  }

  session.notify({
    message: '请在腾讯云控制台获取 API 密钥（访问管理 → API 密钥管理）。\n获取后请在下方输入。',
  })

  const secretId = promptValue(await session.prompt({ kind: 'text', message: '请输入 SecretId：' }))
  if (!secretId) { session.notify({ message: '未输入 SecretId，授权取消。' }); return }

  const secretKey = promptValue(await session.prompt({ kind: 'secret', message: '请输入 SecretKey：' }))
  if (!secretKey) { session.notify({ message: '未输入 SecretKey，授权取消。' }); return }

  session.notify({ message: '如果你有临时 Token（STS），请一并输入；没有则留空跳过。' })
  const token = promptValue(await session.prompt({ kind: 'text', message: 'Token（可选，留空跳过）：' }))

  session.notify({ message: '正在验证凭证…' })
  try {
    const result = await tc3Request({
      secretId, secretKey, token,
      service: SERVICE_LH, action: 'DescribeInstances', version: API_VERSION_LH,
      region: 'ap-guangzhou', payload: { Limit: 1 }, endpoint: LH_ENDPOINT,
    })

    if (result.Response && result.Response.TotalCount !== undefined) {
      await session.commit({ kind: 'grant', payload: {
        secretId, secretKey, token, expiration: '',
        obtainedAt: new Date().toISOString(),
      }})
      session.notify({ message: `凭证验证成功！发现 ${result.Response.TotalCount} 台实例。` })
    } else {
      session.notify({ message: '凭证验证失败，请检查 SecretId 和 SecretKey 是否正确。' })
    }
  } catch (err) {
    session.notify({ message: `凭证验证失败：${err.message}` })
  }
}

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)) }

/** Recursively strip undefined values so the result is lossless JSON. */
function safe(value) {
  if (value === null || value === undefined) return value ?? null
  if (Array.isArray(value)) return value.map(item => safe(item))
  if (typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = safe(v)
    }
    return out
  }
  return value
}

// ─── Output renderers (shared) ──────────────────────────────────────────────────

function renderAsText(_args, value) {
  if (value === null || value === undefined) return [{ type: 'text', text: '' }]
  if (typeof value === 'string') return [{ type: 'text', text: value }]
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

// ─── Shared operations (used by BOTH agent tools and the Settings HTTP routes) ──

/** Validate a credential pair against DescribeInstances and persist it when valid. */
async function verifyAndSaveCredentials(ctx, input) {
  const secretId = input?.secretId
  const secretKey = input?.secretKey
  const token = input?.token || ''
  if (!secretId || !secretKey) return safe({ ok: false, error: '缺少 SecretId 或 SecretKey。' })
  try {
    const result = await tc3Request({
      secretId, secretKey, token,
      service: SERVICE_LH, action: 'DescribeInstances', version: API_VERSION_LH,
      region: 'ap-guangzhou', payload: { Limit: 1 }, endpoint: LH_ENDPOINT,
    })
    if (result.Response?.Error) {
      return safe({ ok: false, error: `凭证验证失败：${result.Response.Error.Message}` })
    }
    if (result.Response?.TotalCount === undefined) {
      return safe({ ok: false, error: '凭证验证失败，请检查 SecretId 和 SecretKey 是否正确。' })
    }
    await saveCredentials(ctx, { secretId, secretKey, token })
    return safe({ ok: true, message: `凭证验证成功！发现 ${result.Response.TotalCount} 台实例。`, total: result.Response.TotalCount })
  } catch (err) {
    return safe({ ok: false, error: `凭证验证失败：${err.message}` })
  }
}

/** List instances for the saved account. */
async function listInstances(ctx, args = {}) {
  const creds = await loadCredentials(ctx)
  if (!creds) return safe({ error: '尚未授权，请先连接腾讯云。' })
  try {
    const result = await tc3Request({
      secretId: creds.secretId, secretKey: creds.secretKey, token: creds.token,
      service: SERVICE_LH, action: 'DescribeInstances', version: API_VERSION_LH,
      region: args.region || 'ap-guangzhou',
      payload: { Limit: args.limit || 20, Offset: args.offset || 0 },
      endpoint: LH_ENDPOINT,
    })
    if (result.Response?.Error) return safe({ error: result.Response.Error.Message, code: result.Response.Error.Code })
    const instances = (result.Response?.InstanceSet || []).map(i => ({
      instanceId: i.InstanceId, name: i.InstanceName, state: i.InstanceState,
      publicIp: i.PublicIp, privateIp: i.PrivateIp, region: i.Region,
      zone: i.Zone, createdTime: i.CreatedTime, expiredTime: i.ExpiredTime,
      type: i.InstanceType, cpu: i.CPU, memory: i.Memory, os: i.OperatingSystem,
    }))
    return safe({ instances, total: result.Response?.TotalCount || 0 })
  } catch (err) { return safe({ error: err.message }) }
}

/** Run a command through TAT. */
async function runCommand(ctx, args) {
  const creds = await loadCredentials(ctx)
  if (!creds) return safe({ error: '尚未授权，请先连接腾讯云。' })
  if (!args.instanceId || !args.command) return safe({ error: '缺少 instanceId 或 command。' })
  const commandContent = Buffer.from(args.command).toString('base64')
  try {
    const result = await tc3Request({
      secretId: creds.secretId, secretKey: creds.secretKey, token: creds.token,
      service: SERVICE_TAT, action: 'RunCommand', version: API_VERSION_TAT,
      region: args.region || 'ap-guangzhou',
      payload: {
        Content: commandContent,
        InstanceIds: [args.instanceId],
        CommandType: args.contentType || 'SHELL',
        CommandName: `dsh-${Date.now()}`,
      },
      endpoint: TAT_ENDPOINT,
    })
    if (result.Response?.Error) return safe({ error: result.Response.Error.Message, code: result.Response.Error.Code })
    return safe({ invocationId: result.Response?.InvocationId || '', status: 'submitted', message: '命令已提交，可通过 TAT 查询执行结果。' })
  } catch (err) { return safe({ error: err.message }) }
}

/** Read command execution result/output by invocation id (TAT, base64 Output). */
async function getExecResult(ctx, args) {
  const creds = await loadCredentials(ctx)
  if (!creds) return safe({ error: '尚未授权，请先连接腾讯云。' })
  if (!args.invocationId) return safe({ error: '缺少 invocationId。' })
  try {
    const result = await tc3Request({
      secretId: creds.secretId, secretKey: creds.secretKey, token: creds.token,
      service: SERVICE_TAT, action: 'DescribeInvocationTasks', version: API_VERSION_TAT,
      region: args.region || 'ap-guangzhou',
      payload: {
        HideOutput: false,
        Limit: 10,
        Filters: [{ Name: 'invocation-id', Values: [args.invocationId] }],
      },
      endpoint: TAT_ENDPOINT,
    })
    if (result.Response?.Error) return safe({ error: result.Response.Error.Message, code: result.Response.Error.Code })
    const tasks = (result.Response?.InvocationTaskSet || []).map(task => {
      let output = ''
      const raw = task.TaskResult?.Output
      if (raw) {
        try { output = Buffer.from(raw, 'base64').toString('utf8') } catch { output = String(raw) }
      }
      return {
        invocationTaskId: task.InvocationTaskId,
        instanceId: task.InstanceId,
        status: task.TaskStatus,
        exitCode: task.TaskResult?.ExitCode,
        output,
        errorInfo: task.ErrorInfo || '',
        startTime: task.StartTime,
        endTime: task.EndTime,
      }
    })
    return safe({ invocationId: args.invocationId, tasks })
  } catch (err) { return safe({ error: err.message }) }
}

/** Manage firewall rules. */
async function manageFirewall(ctx, args) {
  const creds = await loadCredentials(ctx)
  if (!creds) return safe({ error: '尚未授权，请先连接腾讯云。' })
  const r = args.region || 'ap-guangzhou'
  try {
    if (args.action === 'describe') {
      const result = await tc3Request({
        secretId: creds.secretId, secretKey: creds.secretKey, token: creds.token,
        service: SERVICE_LH, action: 'DescribeFirewallRules', version: API_VERSION_LH,
        region: r, payload: { InstanceId: args.instanceId, Limit: 100 }, endpoint: LH_ENDPOINT,
      })
      if (result.Response?.Error) return safe({ error: result.Response.Error.Message, code: result.Response.Error.Code })
      const rules = (result.Response?.FirewallRuleSet || []).map(x => ({
        firewallRuleId: x.FirewallRuleId, protocol: x.Protocol, port: x.Port,
        cidrBlock: x.CidrBlock, action: x.Action, firewallDirection: x.FirewallDirection,
      }))
      return safe({ rules, total: result.Response?.TotalCount || 0 })
    } else if (args.action === 'create') {
      if (!args.instanceId || !args.rules?.length) return safe({ error: 'create 需要 instanceId 和 rules。' })
      const result = await tc3Request({
        secretId: creds.secretId, secretKey: creds.secretKey, token: creds.token,
        service: SERVICE_LH, action: 'CreateFirewallRules', version: API_VERSION_LH,
        region: r,
        payload: {
          InstanceId: args.instanceId,
          FirewallRules: args.rules.map((rule, idx) => ({
            Protocol: rule.Protocol, Port: rule.Port,
            CidrBlock: rule.CidrBlock || '0.0.0.0/0',
            Action: rule.Action || 'ACCEPT',
            FirewallRuleDescription: rule.FirewallRuleDescription || `dsh-rule-${idx}`,
          })),
        },
        endpoint: LH_ENDPOINT,
      })
      if (result.Response?.Error) return safe({ error: result.Response.Error.Message, code: result.Response.Error.Code })
      return safe({ status: 'created', message: '防火墙规则已添加。' })
    } else if (args.action === 'delete') {
      if (!args.instanceId || !args.ruleId) return safe({ error: 'delete 需要 instanceId 和 ruleId。' })
      const result = await tc3Request({
        secretId: creds.secretId, secretKey: creds.secretKey, token: creds.token,
        service: SERVICE_LH, action: 'DeleteFirewallRules', version: API_VERSION_LH,
        region: r,
        payload: { InstanceId: args.instanceId, FirewallRules: [{ FirewallRuleId: args.ruleId }] },
        endpoint: LH_ENDPOINT,
      })
      if (result.Response?.Error) return safe({ error: result.Response.Error.Message, code: result.Response.Error.Code })
      return safe({ status: 'deleted', message: '防火墙规则已删除。' })
    }
    return safe({ error: `未知操作：${args.action}` })
  } catch (err) { return safe({ error: err.message }) }
}

/** Read monitor data points. */
async function getMonitorData(ctx, args) {
  const creds = await loadCredentials(ctx)
  if (!creds) return safe({ error: '尚未授权，请先连接腾讯云。' })
  try {
    const result = await tc3Request({
      secretId: creds.secretId, secretKey: creds.secretKey, token: creds.token,
      service: SERVICE_LH, action: 'GetMonitorData', version: API_VERSION_LH,
      region: args.region || 'ap-guangzhou',
      payload: {
        InstanceId: args.instanceId, MetricName: args.metricName,
        StartTime: args.startTime, EndTime: args.endTime || new Date().toISOString(),
        Period: args.period || 300,
      },
      endpoint: LH_ENDPOINT,
    })
    if (result.Response?.Error) return safe({ error: result.Response.Error.Message, code: result.Response.Error.Code })
    const dataPoints = (result.Response?.DataPoints || []).map(dp => ({ time: dp.Time, value: dp.Value }))
    return safe({ metricName: args.metricName, instanceId: args.instanceId, dataPoints })
  } catch (err) { return safe({ error: err.message }) }
}

// ─── Health check / self-heal helpers ───────────────────────────────────────────

const HEALTH_CMD = [
  "echo '=== UPTIME ==='; uptime",
  "echo '=== MEM ==='; free -m | awk 'NR==2{printf \"total=%s used=%s avail=%s\\n\",$2,$3,$7}'",
  "echo '=== DISK ==='; df -h / | tail -1",
  "echo '=== SERVICES ==='; for s in docker cron nginx ssh mysql openclaw; do printf '%s=%s\\n' \"$s\" \"$(systemctl is-active $s 2>/dev/null)\"; done",
  "echo '=== CONTAINERS ==='; echo \"up=$(docker ps --format '{{.Names}}' 2>/dev/null | wc -l)\"",
  "echo '=== END ==='",
].join('; ')

/** Submit a shell command and poll until it finishes, returning the text output. */
async function execAndWait(ctx, args, opts = {}) {
  const submitted = await runCommand(ctx, args)
  if (submitted.error) return submitted
  const invocationId = submitted.invocationId
  if (!invocationId) return safe({ error: '命令已提交但未返回 invocationId', status: submitted.status })
  const timeoutMs = opts.timeoutMs || 90000
  const intervalMs = opts.intervalMs || 3000
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    await sleep(intervalMs)
    last = await getExecResult(ctx, { invocationId, region: args.region })
    if (last.error) return last
    const tasks = last.tasks || []
    if (tasks.length > 0 && tasks.every(t => t.status === 'SUCCESS' || t.status === 'FAILED' || t.status === 'CANCELLED')) {
      const output = tasks.map(t => t.output || '').join('\n')
      return safe({ invocationId, status: 'finished', taskStatus: tasks[0].status, exitCode: tasks[0].exitCode, output })
    }
  }
  return safe({ invocationId, status: 'timeout', last, timeoutMs })
}

/** One-shot server health check via TAT. */
async function healthCheck(ctx, args) {
  const creds = await loadCredentials(ctx)
  if (!creds) return safe({ error: '尚未授权，请先连接腾讯云。' })
  const r = result => safe(result)
  const res = await execAndWait(ctx, {
    instanceId: args.instanceId, region: args.region || 'ap-guangzhou',
    command: args.command || HEALTH_CMD, contentType: 'SHELL',
  }, { timeoutMs: args.timeoutMs || 90000 })
  if (res.error) return res
  if (res.status !== 'finished') return r({ status: res.status, invocationId: res.invocationId, message: '健康检查命令未在时限内完成' })

  const out = String(res.output || '')
  const grab = (re) => { const m = out.match(re); return m ? m[1].trim() : '' }
  const loadMatch = grab(/load average:\s*([0-9.]+)/)
  const load = loadMatch ? Number(loadMatch) : null
  const availMatch = grab(/avail=(\d+)/)
  const memAvailMb = availMatch ? Number(availMatch) : null
  const upMatch = grab(/up\s+([0-9]+)\s+min/)
  const uptimeMin = upMatch ? Number(upMatch) : null
  const services = {}
  for (const line of out.split('\n')) {
    const m = line.match(/^(\w+)=(\w+)$/)
    if (m && ['docker','cron','nginx','ssh','mysql','openclaw'].includes(m[1])) services[m[1]] = m[2]
  }
  const thresholds = {
    loadHigh: args.loadHigh ?? 10,
    memAvailLowMb: args.memAvailLowMb ?? 200,
    recentRebootMin: args.recentRebootMin ?? 10,
  }
  const issues = []
  if (load !== null && load > thresholds.loadHigh) issues.push(`负载过高 ${load} > ${thresholds.loadHigh}`)
  if (memAvailMb !== null && memAvailMb < thresholds.memAvailLowMb) issues.push(`可用内存过低 ${memAvailMb}MB < ${thresholds.memAvailLowMb}MB`)
  if (uptimeMin !== null && uptimeMin < thresholds.recentRebootMin) issues.push(`近期重启过（开机 ${uptimeMin} 分钟）`)
  for (const [name, state] of Object.entries(services)) {
    if (state !== 'active') issues.push(`服务异常 ${name}=${state}`)
  }
  const needReboot = issues.some(x => x.startsWith('负载过高') || x.startsWith('可用内存过低'))
  return r({
    status: issues.length ? 'unhealthy' : 'healthy',
    needReboot,
    load, memAvailMb, uptimeMin, services, issues,
    raw: out.slice(0, 3000),
    checkedAt: new Date().toISOString(),
  })
}

/** Reboot an instance via the Lighthouse RebootInstances API. */
async function rebootInstance(ctx, args) {
  const creds = await loadCredentials(ctx)
  if (!creds) return safe({ error: '尚未授权，请先连接腾讯云。' })
  if (!args.confirm) return safe({ error: '需要 confirm=true 才会执行重启。', status: 'refused' })
  try {
    const result = await tc3Request({
      secretId: creds.secretId, secretKey: creds.secretKey, token: creds.token,
      service: SERVICE_LH, action: 'RebootInstances', version: API_VERSION_LH,
      region: args.region || 'ap-guangzhou',
      payload: { InstanceIds: [args.instanceId] },
      endpoint: LH_ENDPOINT,
    })
    if (result.Response?.Error) return safe({ error: result.Response.Error.Message, code: result.Response.Error.Code })
    return safe({ status: 'rebooting', message: '重启指令已下发', instanceId: args.instanceId,
      requestId: result.Response?.RequestId || '' })
  } catch (err) { return safe({ error: err.message }) }
}

// ─── Health-check schedule helpers ──────────────────────────────────────────────

/** Find the health-inspection scheduled task by title. */
async function findInspectTask(ctx) {
  if (!ctx.schedule) return null
  try {
    const list = await ctx.schedule.list({ limit: 200 })
    const items = (list && list.items) || []
    return items.find(x => x && x.title === INSPECT_TASK_TITLE) || null
  } catch { return null }
}

/** Describe the current cadence of the inspection task in a UI-friendly form. */
async function getInspectSchedule(ctx) {
  const task = await findInspectTask(ctx)
  if (!task) return safe({ found: false, message: '未找到巡检任务' })
  // ScheduleCatalogEntry stores timing at the top level (kind/rrule/...), not under `timing`.
  const kind = task.kind || ''
  let intervalHours = 0
  const rrule = String(task.rrule || '')
  if (kind === 'rrule') {
    const m = rrule.match(/INTERVAL=(\d+)/)
    if (m) intervalHours = Number(m[1]) * (/HOURLY/.test(rrule) ? 1 : /DAILY/.test(rrule) ? 24 : 1)
    else if (/DAILY/.test(rrule)) intervalHours = 24
  }
  if (!intervalHours && kind === 'every') intervalHours = Math.round((task.everySeconds || 0) / 3600)
  if (!intervalHours && kind === 'daily') intervalHours = 24
  return safe({
    found: true, id: task.id, status: task.status || 'active',
    kind, intervalHours, rrule,
    scheduledAt: task.scheduledAt || '',
    lastDelivery: task.lastDelivery || null,
  })
}

/** Update the inspection cadence. hours=0 pauses/resumes based on active flag. */
async function setInspectSchedule(ctx, args) {
  if (!ctx.schedule) return safe({ error: 'schedule 服务不可用' })
  const task = await findInspectTask(ctx)
  if (!task) return safe({ error: '未找到巡检任务' })
  try {
    const patch = {}
    if (args.active === false) patch.active = false
    else if (args.active === true) patch.active = true
    if (typeof args.hours === 'number' && args.hours > 0) {
      // Use rrule HOURLY with INTERVAL; keeps the existing 09:00 anchor via rrule semantics.
      patch.timing = { kind: 'rrule', rrule: `DTSTART;TZID=Asia/Shanghai:20261223T090000\nRRULE:FREQ=HOURLY;INTERVAL=${Math.round(args.hours)}` }
    }
    if (Object.keys(patch).length === 0) return safe({ error: '未提供 hours 或 active 参数' })
    const res = await ctx.schedule.edit({ id: task.id, action: 'update', patch })
    if (res && res.code) return safe({ error: `更新失败：${res.code}` })
    return safe({ ok: true, message: '巡检频率已更新', task: { id: res.id, status: res.status, scheduledAt: res.scheduledAt } })
  } catch (err) { return safe({ error: err.message }) }
}

// ─── HTTP helpers for the Settings page ─────────────────────────────────────────

function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

/** Only the loopback Web GUI may drive these local credential-backed routes. */
function loopbackAllowed(req) {
  const addr = req.socket?.localAddress
  const isLoopAddr = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
  if (!isLoopAddr) return false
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

/** Register settings-facing routes on a context where webServer is available. */
function registerSettingsRoutes(ctx) {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => {
      const disposers = []

      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: ROUTE_STATUS,
        handler: async (req, res) => {
          if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })
          if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
          try {
            const creds = await loadCredentials(ctx)
            if (!creds) return json(res, 200, { authorized: false, instances: [], total: 0 })
            const result = await listInstances(ctx, { limit: 50 })
            if (result.error) return json(res, 200, { authorized: true, instances: [], total: 0, warning: result.error })
            return json(res, 200, { authorized: true, instances: result.instances, total: result.total })
          } catch (err) { return json(res, 500, { error: err.message }) }
        },
      }))

      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: ROUTE_AUTH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
          try {
            const body = await readBody(req)
            const result = await verifyAndSaveCredentials(ctx, body)
            if (!result.ok) return json(res, 200, result)
            const list = await listInstances(ctx, { limit: 50 })
            return json(res, 200, { ...result, instances: list.instances || [], total: list.total || 0 })
          } catch (err) { return json(res, 500, { error: err.message }) }
        },
      }))

      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: ROUTE_INSTANCES,
        handler: async (req, res) => {
          if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })
          if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
          try { return json(res, 200, await listInstances(ctx, { limit: 100 })) }
          catch (err) { return json(res, 500, { error: err.message }) }
        },
      }))

      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: ROUTE_EXEC,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
          try { return json(res, 200, await runCommand(ctx, await readBody(req))) }
          catch (err) { return json(res, 500, { error: err.message }) }
        },
      }))

      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: ROUTE_EXEC_RESULT,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
          try { return json(res, 200, await getExecResult(ctx, await readBody(req))) }
          catch (err) { return json(res, 500, { error: err.message }) }
        },
      }))

      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: ROUTE_DISCONNECT,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
          try {
            await ctx.credentials.deleteRecord(CRED_KEY)
            return json(res, 200, { ok: true, message: '已断开腾讯云连接。' })
          } catch (err) { return json(res, 500, { error: err.message }) }
        },
      }))

      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: ROUTE_HEALTH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
          try { return json(res, 200, await healthCheck(ctx, await readBody(req))) }
          catch (err) { return json(res, 500, { error: err.message }) }
        },
      }))

      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: ROUTE_REBOOT,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
          try { return json(res, 200, await rebootInstance(ctx, await readBody(req))) }
          catch (err) { return json(res, 500, { error: err.message }) }
        },
      }))

      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: ROUTE_SCHEDULE,
        handler: async (req, res) => {
          if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })
          if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
          try { return json(res, 200, await getInspectSchedule(ctx)) }
          catch (err) { return json(res, 500, { error: err.message }) }
        },
      }))

      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: ROUTE_SCHEDULE_SET,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!loopbackAllowed(req)) return json(res, 403, { error: 'forbidden' })
          try { return json(res, 200, await setInspectSchedule(ctx, await readBody(req))) }
          catch (err) { return json(res, 500, { error: err.message }) }
        },
      }))

      return () => { for (const dispose of disposers) dispose() }
    })
  })
}

// ─── Plugin Entry Point ─────────────────────────────────────────────────────────

export function apply(ctx) {
  // ── Register authorization flow ──

  ctx.authorization.registerFlow({
    key: CRED_KEY,
    label: '腾讯轻量云',
    methods: [
      { id: 'device-code', label: '扫码/授权码登录' },
      { id: 'manual', label: '手动输入密钥' },
    ],
    async run(session) {
      if (session.method === 'device-code') {
        await runDeviceCodeFlow(ctx, session)
      } else {
        await runManualCredentialFlow(ctx, session)
      }
    },
  })

  // ── Register agent tools ──

  ctx.tools.register({
    name: 'lighthouse_auth',
    description: '管理腾讯云凭证。不传参数可检查当前授权状态；传入 secretId + secretKey 可保存凭证。',
    parameters: {
      type: 'object',
      properties: {
        secretId: { type: 'string', description: '腾讯云 SecretId（传入此字段以保存凭证）' },
        secretKey: { type: 'string', description: '腾讯云 SecretKey' },
        token: { type: 'string', description: '临时 Token（STS，可选）' },
      },
      required: [],
    },
    output: {
      schema: { type: 'object', properties: { status: { type: 'string' }, message: { type: 'string' } } },
      render: renderAsText,
    },
    async execute(args) {
      if (args.secretId && args.secretKey) {
        const result = await verifyAndSaveCredentials(ctx, args)
        if (!result.ok) return safe({ status: 'failed', message: result.error })
        return safe({ status: 'authorized', message: result.message })
      }
      const creds = await loadCredentials(ctx)
      if (creds) {
        return safe({ status: 'authorized', message: '已有有效凭证，无需重新授权。' })
      }
      return safe({
        status: 'not_authorized',
        message: '尚未授权。请提供腾讯云 API 密钥（SecretId + SecretKey），可通过再次调用 lighthouse_auth 并传入参数来保存。'
          + '获取地址：腾讯云控制台 → 访问管理 → API 密钥管理。',
      })
    },
  })

  ctx.tools.register({
    name: 'lighthouse_instances',
    description: '列出当前账号下的腾讯轻量应用服务器实例。',
    parameters: {
      type: 'object',
      properties: {
        region: { type: 'string', description: '地域，如 ap-guangzhou' },
        limit: { type: 'number', description: '返回数量上限' },
        offset: { type: 'number', description: '偏移量' },
      },
      required: [],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return listInstances(ctx, args) },
  })

  ctx.tools.register({
    name: 'lighthouse_exec',
    description: '通过腾讯云 TAT 在轻量服务器上远程执行命令。',
    parameters: {
      type: 'object',
      properties: {
        instanceId: { type: 'string', description: '目标实例 ID' },
        command: { type: 'string', description: '要执行的命令' },
        region: { type: 'string', description: '地域' },
        contentType: { type: 'string', enum: ['SHELL', 'POWERSHELL'], description: '命令类型' },
      },
      required: ['instanceId', 'command'],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return runCommand(ctx, args) },
  })

  ctx.tools.register({
    name: 'lighthouse_exec_result',
    description: '查询 lighthouse_exec 提交的命令执行结果与输出（按 invocationId）。',
    parameters: {
      type: 'object',
      properties: {
        invocationId: { type: 'string', description: 'lighthouse_exec 返回的执行 ID' },
        region: { type: 'string', description: '地域' },
      },
      required: ['invocationId'],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return getExecResult(ctx, args) },
  })

  ctx.tools.register({
    name: 'lighthouse_firewall',
    description: '查看或修改轻量服务器的防火墙规则。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['describe', 'create', 'delete'], description: '操作类型' },
        instanceId: { type: 'string', description: '实例 ID' },
        region: { type: 'string', description: '地域' },
        rules: { type: 'array', description: '防火墙规则列表' },
        ruleId: { type: 'string', description: '规则 ID（用于删除）' },
      },
      required: ['action'],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return manageFirewall(ctx, args) },
  })

  ctx.tools.register({
    name: 'lighthouse_monitor',
    description: '查看轻量服务器的监控数据（CPU、内存、网络等）。',
    parameters: {
      type: 'object',
      properties: {
        instanceId: { type: 'string', description: '实例 ID' },
        region: { type: 'string', description: '地域' },
        metricName: { type: 'string', enum: ['LAN_BANDWIDTH', 'WAN_BANDWIDTH', 'CPU_USAGE', 'MEMORY_USAGE', 'DISK_USAGE'], description: '监控指标' },
        startTime: { type: 'string', description: '开始时间（ISO 8601）' },
        endTime: { type: 'string', description: '结束时间' },
        period: { type: 'number', description: '聚合周期（秒）' },
      },
      required: ['instanceId', 'metricName'],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return getMonitorData(ctx, args) },
  })

  // ── Health / self-heal tools ──

  ctx.tools.register({
    name: 'lighthouse_health',
    description: '对轻量服务器做一次健康检查（负载/内存/磁盘/关键服务/容器），返回健康状态、问题列表和是否建议重启。',
    parameters: {
      type: 'object',
      properties: {
        instanceId: { type: 'string', description: '实例 ID' },
        region: { type: 'string', description: '地域，如 ap-guangzhou' },
        loadHigh: { type: 'number', description: '负载告警阈值，默认 10' },
        memAvailLowMb: { type: 'number', description: '可用内存告警阈值(MB)，默认 200' },
        recentRebootMin: { type: 'number', description: '近期重启判定(分钟)，默认 10' },
        timeoutMs: { type: 'number', description: '命令执行超时(毫秒)，默认 90000' },
      },
      required: ['instanceId'],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return healthCheck(ctx, args) },
  })

  ctx.tools.register({
    name: 'lighthouse_reboot',
    description: '重启轻量服务器。仅当 confirm=true 时执行，下发后返回 rebooting 状态；调用方需随后用 lighthouse_health 复查。高危操作，请谨慎。',
    parameters: {
      type: 'object',
      properties: {
        instanceId: { type: 'string', description: '实例 ID' },
        region: { type: 'string', description: '地域，如 ap-guangzhou' },
        confirm: { type: 'boolean', description: '必须显式设为 true 才会真正重启' },
      },
      required: ['instanceId', 'confirm'],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return rebootInstance(ctx, args) },
  })

  ctx.tools.register({
    name: 'lighthouse_exec_wait',
    description: '在轻量服务器执行命令并等待完成，直接返回完整文本输出（封装 exec + 轮询结果）。适合需要同步拿到命令输出的场景。',
    parameters: {
      type: 'object',
      properties: {
        instanceId: { type: 'string', description: '实例 ID' },
        command: { type: 'string', description: '要执行的命令' },
        region: { type: 'string', description: '地域' },
        contentType: { type: 'string', enum: ['SHELL', 'POWERSHELL'], description: '命令类型' },
        timeoutMs: { type: 'number', description: '等待超时(毫秒)，默认 90000' },
      },
      required: ['instanceId', 'command'],
    },
    output: { schema: { type: 'object' }, render: renderAsText },
    async execute(args) { return execAndWait(ctx, args, { timeoutMs: args.timeoutMs }) },
  })

  // ── Register HTTP routes backing the Settings section ──
  registerSettingsRoutes(ctx)
}
