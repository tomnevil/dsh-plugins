# DSH 插件集（tomnevil）

本仓库存放自用/分享的 DeepSeek Harness (DSH) 插件（bundle）。

## 插件列表

| 插件 | 说明 |
| --- | --- |
| `tencent-lighthouse` | 在 DSH 设置页直接管理腾讯云轻量应用服务器（登录、实例列表、健康检查、ssh 执行命令），凭证只存本机、不同步 |
| `ops-cluster` | 把本机 GPU/RPC 集群接入 DSH，提供 cluster_health / cluster_models / cluster_call / cluster_nodes / cluster_exec 五个工具 |

## 安装

1. 下载/克隆本仓库
2. 在 DSH → 插件 → 添加插件 → 选择本地目录（`tencent-lighthouse` 或 `ops-cluster`）
3. 按各插件 `docs/DETAIL.md` 配置（凭证与安全配置都只存本机，不入库）

## 安全说明

- 所有凭证（腾讯云 SecretId/SecretKey、集群网关 apiKey、SSH 私钥路径）都从**库外**的本机配置文件读取，不写入仓库、不入库、不上传。
- `docs/DETAIL.md` 中的地址与路径均为占位示例，请按自己的环境填写。

> 插件基于 DeepSeek Harness 的 bundle 机制；不同 DSH 版本可能需要调整 `package.json` 的 `engines.dsh` 与 patch。