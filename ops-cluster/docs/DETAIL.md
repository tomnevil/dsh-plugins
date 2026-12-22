# 集群运维

连接自建 GPU/RPC 集群，在设置面板或对话中检查集群状态、管理模型、巡检节点。凭证保存在库外配置文件，不随 Obsidian 库同步到云端。

## 功能

- **集群状态**：网关健康（llm / sensenova / comfy / rpc / vram）、已加载模型列表
- **模型测试**：向集群 LLM 发送测试 prompt，验证可用性
- **节点巡检**：通过 SSH 读取节点显存、进程、运行时间（只读）
- **远程执行**：在节点执行命令，需显式 `confirm=true`，危险命令（pkill / kill -9 / rm -rf / reboot / stop-rpc 等）被拒绝
- **设置面板**：一个「集群运维」页面，显示状态、模型、节点巡检和执行入口

## 使用方式

### 设置面板

「设置 → 集群运维」：顶部显示网关状态与模型，节点巡检区选择节点并点「巡检」，执行命令区输入命令并二次确认。

### 对话中

- 「检查集群状态」→ `cluster_health`
- 「列出集群模型」→ `cluster_models`
- 「用集群测一句你好」→ `cluster_call`
- 「巡检 node3 的显存」→ `cluster_nodes`
- 「在 node2 上执行 nvidia-smi，确认执行」→ `cluster_exec`（需 confirm=true）

## 可用工具

| 工具 | 说明 |
|------|------|
| `cluster_health` | 网关健康 + 模型列表（只读） |
| `cluster_models` | 已加载模型参数/上下文/量化（只读） |
| `cluster_call` | 发送测试 prompt 并回复 |
| `cluster_nodes` | SSH 只读巡检（vram/procs/uptime） |
| `cluster_exec` | SSH 执行命令（需 confirm，拒绝危险命令） |

## 配置

配置文件：`cluster-plugin-config.json`（库外，路径按本机环境自行设置）

```json
{
  "gateway": "http://<你的网关地址>:9000",
  "apiKey": "...",
  "sshKey": "<你的 SSH 私钥路径>",
  "sshBin": "<本机 ssh.exe 路径>",
  "nodes": [
    { "id": "node1", "host": "<节点1地址>", "user": "<用户名>", "os": "windows" },
    { "id": "node2", "host": "<节点2地址>", "user": "<用户名>", "os": "linux" },
    { "id": "node3", "host": "<节点3地址>", "user": "<用户名>", "os": "linux" },
    { "id": "node4", "host": "<节点4地址>", "user": "<用户名>", "os": "linux" }
  ]
}
```

> ⚠️ 以上均为占位示例，请按你的实际环境填写；切勿把真实内网地址、SSH 私钥路径或账号写入公开仓库。

可用环境变量 `OPS_CLUSTER_CONFIG` 覆盖配置路径。

## 安全约束

> 库内 [[交付/对LLM集群准入方案的建议-2026-11-05]] 把「AI 助手直连 SSH」列为首要防护对象（11-05 网关崩溃即 AI SSH 停 RPC 所致）。

- 本插件的 `cluster_nodes` 只读，`cluster_exec` 需 `confirm=true` 且拒绝危险命令；
- 命令通过本机 OpenSSH 执行，密钥为无 passphrase 专用 key，仅授权必要节点；
- 使用前请库主明确授权 AI 可执行的命令范围。

## 限制

- 节点 SSH 用户/密码需已配置免密；node2/3/4 的 SSH 用户名需在配置中核准（默认 pnx/xx/rhx）；
- Windows 节点（node1）的巡检命令与 Linux 不同，已按 os 字段区分；
- 配置修改后需重新加载插件（或重启 Harness）才生效。
