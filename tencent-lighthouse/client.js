/**
 * Tencent Lighthouse — DSH Client half.
 *
 * Registers a "腾讯轻量云" section in Settings via the `settings.section` slot,
 * backed by the plugin's own loopback HTTP routes on the Host.
 *
 * Rendered with React.createElement (no JSX / no build step required).
 * @module @local/tencent-lighthouse/client
 */

window.__ModuleLoader__.load({
  id: '@local/tencent-lighthouse',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useCallback, useEffect } = React

    const NAME = 'tencent-lighthouse-client'
    const NS = 'settings.tencentLighthouse'
    const SECTION_ID = 'tencent-lighthouse'

    const zh = {
      'nav.title': '腾讯轻量云',
      'status.connected': '已连接',
      'status.disconnected': '未连接',
      'status.connecting': '连接中…',
      'auth.title': '连接腾讯云',
      'auth.secretId': 'SecretId',
      'auth.secretKey': 'SecretKey',
      'auth.token': '临时 Token（可选）',
      'token.placeholder': 'STS Token，留空跳过',
      'auth.submit': '连接',
      'auth.disconnect': '断开连接',
      'auth.hint': '在腾讯云控制台（访问管理 → API 密钥管理）获取 SecretId 和 SecretKey。',
      'instances.title': '服务器实例',
      'instances.empty': '暂无实例',
      'instances.none': '连接后点击“刷新”查看实例。',
      'instances.refresh': '刷新实例',
      'exec.title': '远程执行命令',
      'exec.instance': '目标实例',
      'exec.select': '选择实例…',
      'exec.command': '命令',
      'exec.placeholder': '例如：uname -a',
      'exec.run': '执行',
      'exec.submitted': '命令已提交，执行 ID：{id}，正在等待结果…',
      'exec.result': '执行结果（状态：{status}，退出码：{code}）',
      'exec.running': '执行中…',
      'exec.noOutput': '（无输出）',
      'exec.needInstance': '请先选择实例并输入命令。',
      'health.title': '服务器健康检查',
      'health.check': '开始体检',
      'health.checking': '体检中…',
      'health.healthy': '健康',
      'health.unhealthy': '异常',
      'health.load': '负载',
      'health.mem': '可用内存',
      'health.uptime': '已运行',
      'health.services': '关键服务',
      'health.issues': '问题',
      'health.none': '无异常',
      'health.reboot': '重启服务器',
      'health.rebootConfirm': '确认重启服务器？重启期间网站会短暂中断，约 2 分钟恢复。',
      'health.rebooting': '重启指令已下发',
      'sched.title': '自动巡检频率',
      'sched.current': '当前：',
      'sched.every': '每 {h} 小时',
      'sched.daily': '每天',
      'sched.notfound': '未配置巡检任务',
      'sched.set': '设置',
      'sched.setting': '设置中…',
      'sched.saved': '巡检频率已更新',
      'sched.pause': '暂停巡检',
      'sched.resume': '恢复巡检',
      'sched.paused': '已暂停',
      'sched.active': '运行中',
      'sched.next': '下次执行',
      'common.error': '错误：{message}',
      'common.loading': '加载中…',
      'common.optional': '可选',
    }
    const en = {
      'nav.title': 'Tencent Lighthouse',
      'status.connected': 'Connected',
      'status.disconnected': 'Not connected',
      'status.connecting': 'Connecting…',
      'auth.title': 'Connect Tencent Cloud',
      'auth.secretId': 'SecretId',
      'auth.secretKey': 'SecretKey',
      'auth.token': 'STS Token (optional)',
      'token.placeholder': 'STS Token, leave blank to skip',
      'auth.submit': 'Connect',
      'auth.disconnect': 'Disconnect',
      'auth.hint': 'Get SecretId and SecretKey in the Tencent Cloud console (CAM → API Keys).',
      'instances.title': 'Servers',
      'instances.empty': 'No instances',
      'instances.none': 'Connect, then click "Refresh" to load instances.',
      'instances.refresh': 'Refresh',
      'exec.title': 'Run command',
      'exec.instance': 'Target instance',
      'exec.select': 'Select an instance…',
      'exec.command': 'Command',
      'exec.placeholder': 'e.g. uname -a',
      'exec.run': 'Run',
      'exec.submitted': 'Command submitted, invocation ID: {id}, waiting for result…',
      'exec.result': 'Result (status: {status}, exit code: {code})',
      'exec.running': 'Running…',
      'exec.noOutput': '(no output)',
      'exec.needInstance': 'Select an instance and enter a command first.',
      'health.title': 'Server health check',
      'health.check': 'Run check',
      'health.checking': 'Checking…',
      'health.healthy': 'Healthy',
      'health.unhealthy': 'Unhealthy',
      'health.load': 'Load',
      'health.mem': 'Available memory',
      'health.uptime': 'Uptime',
      'health.services': 'Key services',
      'health.issues': 'Issues',
      'health.none': 'None',
      'health.reboot': 'Reboot server',
      'health.rebootConfirm': 'Reboot the server? Sites will briefly go offline and recover in ~2 min.',
      'health.rebooting': 'Reboot command sent',
      'sched.title': 'Auto inspection interval',
      'sched.current': 'Current: ',
      'sched.every': 'Every {h} hours',
      'sched.daily': 'Daily',
      'sched.notfound': 'No inspection task configured',
      'sched.set': 'Set',
      'sched.setting': 'Saving…',
      'sched.saved': 'Inspection interval updated',
      'sched.pause': 'Pause',
      'sched.resume': 'Resume',
      'sched.paused': 'Paused',
      'sched.active': 'Active',
      'sched.next': 'Next run',
      'common.error': 'Error: {message}',
      'common.loading': 'Loading…',
      'common.optional': 'optional',
    }

    const css = `
      .tlh-root { padding: 16px 20px; color: var(--dsw-alias-label-primary); font-size: 13px; }
      .tlh-h { font-size: 15px; font-weight: 600; margin: 0 0 12px; }
      .tlh-card { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 14px; margin-bottom: 14px; }
      .tlh-row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
      .tlh-label { width: 92px; flex: none; color: var(--dsw-alias-label-secondary); }
      .tlh-input { flex: 1; min-width: 0; padding: 6px 9px; border-radius: 5px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 13px; }
      .tlh-btn { padding: 6px 14px; border: 1px solid #2563eb; border-radius: 5px; background: #2563eb; color: #ffffff; cursor: pointer; font-size: 13px; font-weight: 500; }
      .tlh-btn:hover { background: #1d4ed8; }
      .tlh-btn:disabled { opacity: .5; cursor: default; }
      .tlh-btn-ghost { background: rgba(128,128,128,.12); border: 1px solid #8a94a6; color: var(--dsw-alias-label-primary); }
      .tlh-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; margin-right: 6px; }
      .tlh-ok { color: var(--dsw-alias-state-success-primary); }
      .tlh-err { color: var(--dsw-alias-state-error-primary); }
      .tlh-muted { color: var(--dsw-alias-label-secondary); }
      .tlh-inst { border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; padding: 9px 11px; margin-bottom: 8px; }
      .tlh-inst-title { font-weight: 600; }
      .tlh-pre { white-space: pre-wrap; word-break: break-all; background: var(--dsw-alias-bg-base); border-radius: 5px; padding: 8px; margin-top: 8px; font-size: 12px; }
      .tlh-badge { display:inline-block; padding:2px 8px; border-radius:10px; font-size:12px; font-weight:600; }
      .tlh-badge-ok { background: var(--dsw-alias-state-success-bg); color: var(--dsw-alias-state-success-primary); }
      .tlh-badge-bad { background: var(--dsw-alias-state-error-bg); color: var(--dsw-alias-state-error-primary); }
      .tlh-stat { display:flex; gap:14px; flex-wrap:wrap; margin:10px 0; }
      .tlh-stat span { color: var(--dsw-alias-label-secondary); }
      .tlh-stat b { color: var(--dsw-alias-label-primary); }
      .tlh-hint { font-size:12px; color:var(--dsw-alias-label-secondary); margin:6px 0; }
    `

    const PATH = {
      status: '/plugins/tencent-lighthouse/status',
      auth: '/plugins/tencent-lighthouse/auth',
      instances: '/plugins/tencent-lighthouse/instances',
      exec: '/plugins/tencent-lighthouse/exec',
      execResult: '/plugins/tencent-lighthouse/exec-result',
      disconnect: '/plugins/tencent-lighthouse/disconnect',
      health: '/plugins/tencent-lighthouse/health',
      reboot: '/plugins/tencent-lighthouse/reboot',
      schedule: '/plugins/tencent-lighthouse/schedule',
      scheduleSet: '/plugins/tencent-lighthouse/schedule-set',
    }

    async function api(path, options) {
      const response = await fetch(path, options)
      const text = await response.text()
      let data
      try { data = text ? JSON.parse(text) : {} }
      catch {
        throw new Error(response.ok ? 'invalid response' : (text || `HTTP ${response.status}`))
      }
      if (!response.ok) throw new Error(data?.error || text || `HTTP ${response.status}`)
      return data
    }

    function LighthouseSettings(props) {
      const { t } = props
      const h = React.createElement
      const [status, setStatus] = React.useState({ loading: true })
      const [secretId, setSecretId] = React.useState('')
      const [secretKey, setSecretKey] = React.useState('')
      const [token, setToken] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [message, setMessage] = React.useState('')
      const [error, setError] = React.useState('')
      const [selected, setSelected] = React.useState('')
      const [command, setCommand] = React.useState('')
      const [result, setResult] = React.useState('')
      const [health, setHealth] = React.useState(null)
      const [checking, setChecking] = React.useState(false)
      const [sched, setSched] = React.useState(null)
      const [schedHours, setSchedHours] = React.useState('24')
      const [savingSched, setSavingSched] = React.useState(false)

      const loadSchedule = useCallback(async () => {
        try {
          const data = await api(PATH.schedule)
          setSched(data)
          if (data.found && data.intervalHours) setSchedHours(String(data.intervalHours))
        } catch (err) { /* 静默 */ }
      }, [])

      const runHealth = useCallback(async (instanceId) => {
        if (!instanceId) return
        setChecking(true)
        try {
          const data = await api(PATH.health, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ instanceId }),
          })
          if (!data.error) setHealth(data)
        } catch (err) { /* 自动体检失败不打扰用户，可手动重试 */ }
        finally { setChecking(false) }
      }, [])

      const loadStatus = useCallback(async () => {
        setStatus({ loading: true })
        try {
          const data = await api(PATH.status)
          setStatus(data)
          const firstId = data.instances && data.instances.length > 0 ? data.instances[0].instanceId : ''
          setSelected(current => (firstId && !current ? firstId : current))
          if (firstId) runHealth(firstId)
          if (data.warning) setError(data.warning)
        } catch (err) {
          setError(String(err && err.message ? err.message : err))
        } finally {
          setStatus(s => ({ ...s, loading: false }))
        }
      }, [runHealth])

      React.useEffect(() => { loadStatus(); loadSchedule() }, [loadStatus, loadSchedule])

      const onConnect = async () => {
        setBusy(true); setMessage(''); setError('')
        try {
          const data = await api(PATH.auth, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ secretId, secretKey, token }),
          })
          if (!data.ok) setError(data.error || 'unknown error')
          else {
            setMessage(data.message || t('status.connected'))
            setSecretKey('')
            if (Array.isArray(data.instances)) {
              setStatus({ authorized: true, instances: data.instances, total: data.total || 0 })
              setSelected(data.instances[0]?.instanceId || '')
            } else {
              await loadStatus()
            }
          }
        } catch (err) { setError(String(err && err.message ? err.message : err)) }
        finally { setBusy(false) }
      }

      const onDisconnect = async () => {
        setBusy(true); setMessage(''); setError('')
        try {
          const data = await api(PATH.disconnect, { method: 'POST' })
          if (!data.ok) setError(data.error || 'unknown error')
          else {
            setMessage(data.message)
            setStatus({ authorized: false, instances: [], total: 0 })
            setSelected(''); setSecretId(''); setSecretKey(''); setToken(''); setCommand(''); setResult('')
          }
        } catch (err) { setError(String(err && err.message ? err.message : err)) }
        finally { setBusy(false) }
      }

      const onRefresh = async () => {
        setBusy(true); setError('')
        try {
          const data = await api(PATH.instances)
          if (data.error) setError(data.error)
          else {
            setStatus(s => ({ ...s, authorized: true, instances: data.instances, total: data.total }))
            if (data.instances && data.instances.length > 0) setSelected(data.instances[0].instanceId)
          }
        } catch (err) { setError(String(err && err.message ? err.message : err)) }
        finally { setBusy(false) }
      }

      const onRun = async () => {
        if (!selected || !command.trim()) { setError(t('exec.needInstance')); return }
        setBusy(true); setError(''); setResult('')
        try {
          const data = await api(PATH.exec, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ instanceId: selected, command, contentType: 'SHELL' }),
          })
          if (data.error) { setError(data.error); return }
          const invocationId = data.invocationId || ''
          setResult(t('exec.submitted', { id: invocationId || '-' }))
          if (!invocationId) return

          // Poll TAT until the task finishes (bounded), then show decoded output.
          const deadline = Date.now() + 30000
          while (Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 2000))
            const res = await api(PATH.execResult, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ invocationId }),
            })
            if (res.error) { setError(res.error); return }
            const tasks = res.tasks || []
            const done = tasks.find(x => x.status === 'SUCCESS' || x.status === 'FAILED')
            if (done) {
              const status = done.status
              const code = done.exitCode === undefined ? '-' : done.exitCode
              const body = (done.output && done.output.trim()) ? done.output : t('exec.noOutput')
              const errInfo = done.errorInfo ? `\n${done.errorInfo}` : ''
              setResult(`${t('exec.result', { status, code })}\n${body}${errInfo}`)
              return
            }
          }
          setResult(t('exec.submitted', { id: invocationId }) + `\n${t('exec.running')}`)
        } catch (err) { setError(String(err && err.message ? err.message : err)) }
        finally { setBusy(false) }
      }

      const onCheckHealth = async () => {
        if (!selected) { setError(t('exec.needInstance')); return }
        setError('')
        await runHealth(selected)
      }

      const onReboot = async () => {
        if (!selected) { setError(t('exec.needInstance')); return }
        if (!window.confirm(t('health.rebootConfirm'))) return
        setBusy(true); setError('')
        try {
          const data = await api(PATH.reboot, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ instanceId: selected, confirm: true }),
          })
          if (data.error) setError(data.error)
          else { setMessage(t('health.rebooting')); setHealth(null) }
        } catch (err) { setError(String(err && err.message ? err.message : err)) }
        finally { setBusy(false) }
      }

      const onSaveSchedule = async () => {
        setSavingSched(true); setError(''); setMessage('')
        try {
          const data = await api(PATH.scheduleSet, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hours: Number(schedHours) }),
          })
          if (data.error) setError(data.error)
          else { setMessage(t('sched.saved')); await loadSchedule() }
        } catch (err) { setError(String(err && err.message ? err.message : err)) }
        finally { setSavingSched(false) }
      }

      const onToggleSchedule = async () => {
        if (!sched || !sched.found) return
        const nextActive = sched.status === 'paused'
        setSavingSched(true); setError(''); setMessage('')
        try {
          const data = await api(PATH.scheduleSet, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: nextActive }),
          })
          if (data.error) setError(data.error)
          else { setMessage(nextActive ? t('sched.active') : t('sched.paused')); await loadSchedule() }
        } catch (err) { setError(String(err && err.message ? err.message : err)) }
        finally { setSavingSched(false) }
      }

      const connected = status.authorized === true
      const instances = status.instances || []

      return h('div', { className: 'tlh-root' },
        h('style', null, css),
        h('h2', { className: 'tlh-h' }, t('nav.title')),
        error ? h('div', { className: 'tlh-err' }, t('common.error', { message: error })) : null,
        message ? h('div', { className: 'tlh-ok', style: { marginBottom: 10 } }, message) : null,

        h('div', { className: 'tlh-card' },
          h('div', null,
            h('span', { className: 'tlh-dot', style: { background: connected ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-idle-primary)' } }),
            status.loading ? t('common.loading') : (connected ? t('status.connected') : t('status.disconnected'))
          ),
          connected
            ? h('div', { className: 'tlh-row', style: { marginTop: 10 } },
                h('button', { className: 'tlh-btn tlh-btn-ghost', disabled: busy, onClick: onDisconnect }, t('auth.disconnect')))
            : h('div', { style: { marginTop: 10 } },
                h('div', { className: 'tlh-muted', style: { marginBottom: 8 } }, t('auth.hint')),
                h('div', { className: 'tlh-row' },
                  h('span', { className: 'tlh-label' }, t('auth.secretId')),
                  h('input', { className: 'tlh-input', value: secretId, onChange: e => setSecretId(e.target.value) })
                ),
                h('div', { className: 'tlh-row' },
                  h('span', { className: 'tlh-label' }, t('auth.secretKey')),
                  h('input', { className: 'tlh-input', type: 'password', value: secretKey, onChange: e => setSecretKey(e.target.value) })
                ),
                h('div', { className: 'tlh-row' },
                  h('span', { className: 'tlh-label' }, t('auth.token')),
                  h('input', { className: 'tlh-input', placeholder: t('token.placeholder'), value: token, onChange: e => setToken(e.target.value) })
                ),
                h('div', { className: 'tlh-row' },
                  h('button', { className: 'tlh-btn', disabled: busy, onClick: onConnect }, t('auth.submit'))
                )
              )
        ),

        connected && h('div', { className: 'tlh-card' },
          h('div', { className: 'tlh-row', style: { justifyContent: 'space-between' } },
            h('span', { className: 'tlh-h', style: { margin: 0 } }, t('instances.title') + `（${status.total || 0}）`),
            h('button', { className: 'tlh-btn tlh-btn-ghost', disabled: busy, onClick: onRefresh }, t('instances.refresh'))
          ),
          instances.length === 0
            ? h('div', { className: 'tlh-muted' }, t('instances.none'))
            : instances.map(inst => h('div', { key: inst.instanceId, className: 'tlh-inst' },
                h('div', { className: 'tlh-inst-title' }, inst.name || inst.instanceId),
                h('div', { className: 'tlh-muted' },
                  `${inst.instanceId} · ${inst.state || ''}${inst.publicIp ? ' · ' + inst.publicIp : ''}${inst.region ? ' · ' + inst.region : ''}`)
              ))
        ),

        connected && instances.length > 0 && h('div', { className: 'tlh-card' },
          h('div', { className: 'tlh-h' }, t('exec.title')),
          h('div', { className: 'tlh-row' },
            h('span', { className: 'tlh-label' }, t('exec.instance')),
            h('select', { className: 'tlh-input', value: selected, onChange: e => setSelected(e.target.value) },
              instances.map(inst => h('option', { key: inst.instanceId, value: inst.instanceId },
                (inst.name || inst.instanceId) + ' (' + inst.instanceId + ')')))
          ),
          h('div', { className: 'tlh-row' },
            h('span', { className: 'tlh-label' }, t('exec.command')),
            h('input', { className: 'tlh-input', placeholder: t('exec.placeholder'), value: command, onChange: e => setCommand(e.target.value) })
          ),
          h('div', { className: 'tlh-row' },
            h('button', { className: 'tlh-btn', disabled: busy, onClick: onRun }, t('exec.run'))
          ),
          result ? h('div', { className: 'tlh-pre' }, result) : null
        ),

        connected && instances.length > 0 && h('div', { className: 'tlh-card' },
          h('div', { className: 'tlh-row', style: { justifyContent: 'space-between' } },
            h('span', { className: 'tlh-h', style: { margin: 0 } }, t('health.title')),
            h('button', { className: 'tlh-btn tlh-btn-ghost', disabled: checking || busy, onClick: onCheckHealth },
              checking ? t('health.checking') : t('health.check'))
          ),
          !health && checking ? h('div', { className: 'tlh-muted' }, t('health.checking')) : null,
          health ? h('div', null,
            h('div', { className: 'tlh-row' },
              h('span', { className: 'tlh-badge ' + (health.status === 'healthy' ? 'tlh-badge-ok' : 'tlh-badge-bad') },
                health.status === 'healthy' ? t('health.healthy') : t('health.unhealthy'))
            ),
            h('div', { className: 'tlh-stat' },
              h('span', null, t('health.load') + ': ', h('b', null, String(health.load ?? '-'))),
              h('span', null, t('health.mem') + ': ', h('b', null, (health.memAvailMb ?? '-') + ' MB')),
              h('span', null, t('health.uptime') + ': ', h('b', null, (health.uptimeMin ?? '-') + ' min'))
            ),
            health.services ? h('div', { className: 'tlh-muted' },
              t('health.services') + ': ' + Object.entries(health.services).map(([k, v]) => k + '=' + v).join(', ')) : null,
            health.issues && health.issues.length > 0
              ? h('div', { className: 'tlh-err' }, t('health.issues') + ': ' + health.issues.join('；'))
              : h('div', { className: 'tlh-ok' }, t('health.none')),
            h('div', { className: 'tlh-row', style: { marginTop: 10 } },
              h('button', { className: 'tlh-btn tlh-btn-ghost', disabled: busy, onClick: onReboot }, t('health.reboot'))
            )
          ) : null
        ),

        h('div', { className: 'tlh-card' },
          h('div', { className: 'tlh-h' }, t('sched.title')),
          !sched ? h('div', { className: 'tlh-muted' }, t('common.loading'))
          : !sched.found ? h('div', { className: 'tlh-muted' }, t('sched.notfound'))
          : h('div', null,
              h('div', { className: 'tlh-row' },
                h('span', { className: 'tlh-badge ' + (sched.status === 'paused' ? 'tlh-badge-bad' : 'tlh-badge-ok') },
                  sched.status === 'paused' ? t('sched.paused') : t('sched.active')),
                h('span', { className: 'tlh-muted' }, t('sched.current') + (sched.intervalHours ? t('sched.every', { h: sched.intervalHours }) : '—'))
              ),
              sched.scheduledAt ? h('div', { className: 'tlh-hint' }, t('sched.next') + ': ' + String(sched.scheduledAt).slice(0, 16).replace('T', ' ')) : null,
              h('div', { className: 'tlh-row', style: { marginTop: 8 } },
                h('span', { className: 'tlh-label' }, t('sched.every', { h: '' }).trim()),
                h('select', { className: 'tlh-input', value: schedHours, onChange: e => setSchedHours(e.target.value) },
                  h('option', { value: '6' }, t('sched.every', { h: 6 })),
                  h('option', { value: '12' }, t('sched.every', { h: 12 })),
                  h('option', { value: '24' }, t('sched.every', { h: 24 })),
                  h('option', { value: '48' }, t('sched.every', { h: 48 }))
                ),
                h('button', { className: 'tlh-btn', disabled: savingSched || busy, onClick: onSaveSchedule },
                  savingSched ? t('sched.setting') : t('sched.set'))
              ),
              h('div', { className: 'tlh-row' },
                h('button', { className: 'tlh-btn tlh-btn-ghost', disabled: savingSched || busy, onClick: onToggleSchedule },
                  sched.status === 'paused' ? t('sched.resume') : t('sched.pause'))
              )
            )
        )
      )
    }

    function LighthouseIcon(iconProps) {
      const h = React.createElement
      const edge = typeof iconProps?.size === 'number' ? iconProps.size : 16
      return h('svg', {
        width: edge, height: edge, viewBox: '0 0 24 24', 'aria-hidden': true,
        style: { display: 'block', opacity: iconProps?.active === false ? 0.7 : 1 },
      },
        h('rect', { x: 3, y: 4, width: 18, height: 6, rx: 1.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6 }),
        h('rect', { x: 3, y: 14, width: 18, height: 6, rx: 1.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6 }),
        h('circle', { cx: 6.5, cy: 7, r: 1, fill: 'var(--dsw-alias-state-success-primary)' }),
        h('circle', { cx: 6.5, cy: 17, r: 1, fill: 'var(--dsw-alias-state-success-primary)' })
      )
    }

    function apply(ctx) {
      try {
        ctx.effect(() => ctx.locale.register(NS, 'zh', zh), NAME + ': zh')
        ctx.effect(() => ctx.locale.register(NS, 'en', en), NAME + ': en')
        const t = ctx.locale.bind(NS)

        const disposeSection = ctx.slots.inject('settings.section', () => {
          const disposers = []
          disposers.push(ctx.slots.register({
            name: 'settings.section',
            id: SECTION_ID,
            order: 40,
            label: () => t('nav.title'),
            locale: NS,
            inject: () => ({ t }),
          }, LighthouseSettings))

          try {
            disposers.push(ctx.slots.inject('settings.section.icon', () => {
              return ctx.slots.register({
                name: 'settings.section.icon',
                id: SECTION_ID,
                locale: NS,
              }, LighthouseIcon)
            }))
          } catch (err) {
            console.error('[tencent-lighthouse] section icon failed (page unaffected):', err)
          }

          return () => { for (const d of disposers) { try { d() } catch {} } }
        })
        ctx.effect(() => disposeSection, NAME + ': settings.section')
      } catch (err) {
        console.error('[tencent-lighthouse] client failed to load (host tools unaffected):', err)
      }
    }

    return { name: NAME, inject: ['slots', 'locale'], apply }
  },
})
