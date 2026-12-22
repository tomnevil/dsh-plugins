/**
 * Ops Cluster — DSH Client half.
 * Registers a "集群运维" section in Settings, backed by loopback HTTP routes.
 * Rendered with React.createElement (no JSX / no build step).
 * @module @local/ops-cluster/client
 */

window.__ModuleLoader__.load({
  id: '@local/ops-cluster',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useCallback, useEffect } = React

    const NAME = 'ops-cluster-client'
    const NS = 'settings.opsCluster'
    const SECTION_ID = 'ops-cluster'

    const zh = {
      'nav.title': '集群运维',
      'status.title': '集群状态',
      'status.gateway': '网关',
      'status.healthy': '正常',
      'status.unhealthy': '异常',
      'status.models': '已加载模型',
      'status.none': '（无）',
      'status.refresh': '刷新',
      'models.title': '模型',
      'nodes.title': '节点巡检',
      'nodes.select': '选择节点',
      'nodes.check': '巡检',
      'nodes.checking': '巡检中…',
      'nodes.output': '输出',
      'exec.title': '执行命令（需确认）',
      'exec.command': '命令',
      'exec.placeholder': '例如：nvidia-smi',
      'exec.run': '执行',
      'exec.confirm': '确认执行？此命令将在所选节点上运行。',
      'exec.warning': '危险命令会被拒绝；请谨慎使用。',
      'common.error': '错误：{message}',
      'common.loading': '加载中…',
      'common.ok': '完成',
    }
    const en = {
      'nav.title': 'Cluster Ops',
      'status.title': 'Cluster status',
      'status.gateway': 'Gateway',
      'status.healthy': 'Healthy',
      'status.unhealthy': 'Unhealthy',
      'status.models': 'Loaded models',
      'status.none': '(none)',
      'status.refresh': 'Refresh',
      'models.title': 'Models',
      'nodes.title': 'Node inspection',
      'nodes.select': 'Select node',
      'nodes.check': 'Inspect',
      'nodes.checking': 'Inspecting…',
      'nodes.output': 'Output',
      'exec.title': 'Run command (confirmed)',
      'exec.command': 'Command',
      'exec.placeholder': 'e.g. nvidia-smi',
      'exec.run': 'Run',
      'exec.confirm': 'Confirm execution? This command will run on the selected node.',
      'exec.warning': 'Dangerous commands are rejected; use with care.',
      'common.error': 'Error: {message}',
      'common.loading': 'Loading…',
      'common.ok': 'Done',
    }

    const css = `
      .oc-root { padding:16px 20px; color:var(--dsw-alias-label-primary); font-size:13px; }
      .oc-h { font-size:15px; font-weight:600; margin:0 0 12px; }
      .oc-card { background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:8px; padding:14px; margin-bottom:14px; }
      .oc-row { display:flex; align-items:center; gap:8px; margin-bottom:8px; }
      .oc-label { width:88px; flex:none; color:var(--dsw-alias-label-secondary); }
      .oc-input { flex:1; min-width:0; padding:6px 9px; border-radius:5px; border:1px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font-size:13px; }
      .oc-btn { padding:6px 14px; border:1px solid #2563eb; border-radius:5px; background:#2563eb; color:#fff; cursor:pointer; font-size:13px; font-weight:500; }
      .oc-btn:hover { background:#1d4ed8; }
      .oc-btn:disabled { opacity:.5; cursor:default; }
      .oc-btn-ghost { background:rgba(128,128,128,.12); border:1px solid #8a94a6; color:var(--dsw-alias-label-primary); }
      .oc-ok { color:var(--dsw-alias-state-success-primary); }
      .oc-err { color:var(--dsw-alias-state-error-primary); }
      .oc-muted { color:var(--dsw-alias-label-secondary); }
      .oc-pre { white-space:pre-wrap; word-break:break-all; background:var(--dsw-alias-bg-base); border-radius:5px; padding:8px; margin-top:8px; font-size:12px; max-height:360px; overflow:auto; }
      .oc-badge { display:inline-block; padding:2px 8px; border-radius:10px; font-size:12px; font-weight:600; }
      .oc-badge-ok { background:var(--dsw-alias-state-success-bg); color:var(--dsw-alias-state-success-primary); }
      .oc-badge-bad { background:var(--dsw-alias-state-error-bg); color:var(--dsw-alias-state-error-primary); }
      .oc-chip { display:inline-block; padding:2px 8px; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; margin:2px 4px 2px 0; font-size:12px; }
    `

    const PATH = {
      status: '/plugins/ops-cluster/status',
      health: '/plugins/ops-cluster/health',
      models: '/plugins/ops-cluster/models',
      nodes: '/plugins/ops-cluster/nodes',
      exec: '/plugins/ops-cluster/exec',
    }

    async function api(path, options) {
      const response = await fetch(path, options)
      const text = await response.text()
      let data
      try { data = text ? JSON.parse(text) : {} }
      catch { throw new Error(response.ok ? 'invalid response' : (text || `HTTP ${response.status}`)) }
      if (!response.ok) throw new Error(data?.error || text || `HTTP ${response.status}`)
      return data
    }

    function ClusterSettings(props) {
      const { t } = props
      const [status, setStatus] = useState({ loading: true })
      const [health, setHealth] = useState(null)
      const [models, setModels] = useState([])
      const [error, setError] = useState('')
      const [selected, setSelected] = useState('')
      const [nodeOut, setNodeOut] = useState('')
      const [checking, setChecking] = useState(false)
      const [command, setCommand] = useState('')
      const [execOut, setExecOut] = useState('')

      const loadAll = useCallback(async () => {
        setError('')
        try {
          const st = await api(PATH.status)
          setStatus(st)
          const first = st.nodes && st.nodes[0] ? st.nodes[0].id : ''
          setSelected(cur => (first && !cur ? first : cur))
          const [h, m] = await Promise.all([api(PATH.health), api(PATH.models)])
          setHealth(h)
          setModels(m.models || [])
        } catch (err) {
          setError(String(err && err.message ? err.message : err))
        } finally {
          setStatus(s => ({ ...s, loading: false }))
        }
      }, [])

      useEffect(() => { loadAll() }, [loadAll])

      const onInspect = async () => {
        if (!selected) return
        setChecking(true); setNodeOut(''); setError('')
        try {
          const data = await api(PATH.nodes, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ node: selected, check: 'all' }),
          })
          if (data.error) setError(data.error)
          else setNodeOut(data.output || t('status.none'))
        } catch (err) { setError(String(err && err.message ? err.message : err)) }
        finally { setChecking(false) }
      }

      const onExec = async () => {
        if (!selected || !command.trim()) return
        if (!window.confirm(t('exec.confirm'))) return
        setError(''); setExecOut('')
        try {
          const data = await api(PATH.exec, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ node: selected, command, confirm: true }),
          })
          if (data.error) setError(data.error)
          else setExecOut(data.output || t('common.ok'))
        } catch (err) { setError(String(err && err.message ? err.message : err)) }
      }

      const llmUp = health?.health?.llm?.up === true
      const nodes = status.nodes || []

      return h('div', { className: 'oc-root' },
        h('style', null, css),
        h('h2', { className: 'oc-h' }, t('nav.title')),
        error ? h('div', { className: 'oc-err' }, t('common.error', { message: error })) : null,

        h('div', { className: 'oc-card' },
          h('div', { className: 'oc-row', style: { justifyContent: 'space-between' } },
            h('span', { className: 'oc-h', style: { margin: 0 } }, t('status.title')),
            h('button', { className: 'oc-btn oc-btn-ghost', onClick: loadAll }, t('status.refresh'))
          ),
          status.loading ? h('div', { className: 'oc-muted' }, t('common.loading')) : h('div', null,
            h('div', { className: 'oc-row' },
              h('span', { className: 'oc-label' }, t('status.gateway')),
              h('span', null, status.gateway || '-')
            ),
            health ? h('div', { className: 'oc-row' },
              h('span', { className: 'oc-label' }, 'LLM'),
              h('span', { className: 'oc-badge ' + (llmUp ? 'oc-badge-ok' : 'oc-badge-bad') },
                llmUp ? t('status.healthy') : t('status.unhealthy'))
            ) : null,
            h('div', { className: 'oc-row', style: { alignItems: 'flex-start' } },
              h('span', { className: 'oc-label' }, t('status.models')),
              h('span', null, models.length ? models.map(m =>
                h('span', { key: m.id, className: 'oc-chip' }, m.id)
              ) : t('status.none'))
            )
          )
        ),

        h('div', { className: 'oc-card' },
          h('div', { className: 'oc-h' }, t('nodes.title')),
          h('div', { className: 'oc-row' },
            h('span', { className: 'oc-label' }, t('nodes.select')),
            h('select', { className: 'oc-input', value: selected, onChange: e => setSelected(e.target.value) },
              nodes.map(n => h('option', { key: n.id, value: n.id }, n.label || n.id))
            ),
            h('button', { className: 'oc-btn', disabled: checking || !selected, onClick: onInspect },
              checking ? t('nodes.checking') : t('nodes.check'))
          ),
          nodeOut ? h('div', { className: 'oc-pre' }, nodeOut) : null
        ),

        h('div', { className: 'oc-card' },
          h('div', { className: 'oc-h' }, t('exec.title')),
          h('div', { className: 'oc-muted', style: { marginBottom: 8 } }, t('exec.warning')),
          h('div', { className: 'oc-row' },
            h('span', { className: 'oc-label' }, t('exec.command')),
            h('input', { className: 'oc-input', placeholder: t('exec.placeholder'), value: command, onChange: e => setCommand(e.target.value) })
          ),
          h('div', { className: 'oc-row' },
            h('button', { className: 'oc-btn', disabled: !selected || !command.trim(), onClick: onExec }, t('exec.run'))
          ),
          execOut ? h('div', { className: 'oc-pre' }, execOut) : null
        )
      )
    }

    function ClusterIcon(iconProps) {
      const edge = typeof iconProps?.size === 'number' ? iconProps.size : 16
      return h('svg', {
        width: edge, height: edge, viewBox: '0 0 24 24', 'aria-hidden': true,
        style: { display: 'block', opacity: iconProps?.active === false ? 0.7 : 1 },
      },
        h('rect', { x: 3, y: 5, width: 18, height: 5, rx: 1, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5 }),
        h('rect', { x: 3, y: 12, width: 18, height: 5, rx: 1, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5 }),
        h('rect', { x: 3, y: 19, width: 18, height: 3, rx: 1, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5 }),
        h('circle', { cx: 6, cy: 7.5, r: 1, fill: 'var(--dsw-alias-state-success-primary)' }),
        h('circle', { cx: 6, cy: 14.5, r: 1, fill: 'var(--dsw-alias-state-success-primary)' })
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
            name: 'settings.section', id: SECTION_ID, order: 45,
            label: () => t('nav.title'), locale: NS, inject: () => ({ t }),
          }, ClusterSettings))
          try {
            disposers.push(ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
              name: 'settings.section.icon', id: SECTION_ID, locale: NS,
            }, ClusterIcon)))
          } catch (err) {
            console.error('[ops-cluster] section icon failed:', err)
          }
          return () => { for (const d of disposers) { try { d() } catch {} } }
        })
        ctx.effect(() => disposeSection, NAME + ': settings.section')
      } catch (err) {
        console.error('[ops-cluster] client failed to load (host tools unaffected):', err)
      }
    }

    return { name: NAME, inject: ['slots', 'locale'], apply }
  },
})
