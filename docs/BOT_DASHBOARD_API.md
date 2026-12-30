# Bot 数据看板 — 接口对接文档

面向 Bot 侧开发者。Bot 把状态与事件上报到任务管理系统，后端落库，前端看板展示。

- 版本：v1.0
- 更新日期：2026-12-30
- 看板页面：`/dashboard/bots`

## 一、鉴权

所有**上报**接口（POST）需要请求头 `x-bot-key`，值由服务端配置项 `BOT_API_KEY` 决定。

```bash
curl -X POST http://<服务器>:5000/api/bot/status \
  -H "x-bot-key: <你的密钥>" \
  -H "Content-Type: application/json" \
  -d '{...}'
```

| 情况 | 返回 |
|---|---|
| 密钥正确 | `200` |
| 密钥缺失或错误 | `401 上报密钥无效` |
| 服务端未配置 `BOT_API_KEY` | `503 服务端未配置 BOT_API_KEY，已拒绝上报请求` |

**读取**接口（GET）走系统登录态（`Authorization: Bearer <登录token>`），普通用户即可查看，不限管理员。

## 二、状态快照上报

`POST /api/bot/status`

**建议频率：1~5 分钟一次**（定时上报当前状态）。

请求体：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `bot_id` | string | 是 | Bot 唯一标识，用于筛选与关联 |
| `bot_name` | string | 是 | Bot 名称，看板展示 |
| `status` | enum | 是 | `working` / `idle` / `waiting_user` / `error` / `done` |
| `current_task` | string | 否 | 当前任务摘要，建议 ≤80 字 |
| `last_active_at` | datetime | 否 | 最后活跃时间，缺省取上报时间 |
| `usage_tokens_week` | int | 否 | 本周已用 token |
| `usage_percent` | float | 否 | 本周额度占比，`0~100`，越界会返回 400 |
| `team` | string | 否 | 所属团队/分组 |
| `reported_at` | datetime | 否 | 上报时间，缺省取当前时间 |
| `extra` | object | 否 | 扩展字段，原样存入 TEXT 列 |

```json
{
  "bot_id": "research-bot",
  "bot_name": "调研助手",
  "status": "working",
  "current_task": "正在整理竞品分析报告",
  "usage_percent": 23.5,
  "team": "内容组",
  "reported_at": "2026-12-30T06:12:00Z"
}
```

### 状态枚举

| 值 | 含义 | 看板配色 |
|---|---|---|
| `working` | 正在执行任务 | 蓝 |
| `idle` | 空闲 | 灰 |
| `waiting_user` | 等待用户处理 | 黄 |
| `error` | 出错 | 红 |
| `done` | 任务完成 | 绿 |

## 三、事件上报

`POST /api/bot/event`

**建议频率：发生即报**（实时）。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `bot_id` | string | 是 | Bot ID |
| `event_type` | enum | 是 | 见下表 |
| `title` | string | 是 | 事件标题 |
| `summary` | string | 否 | 一句话描述 |
| `payload` | object | 否 | 详细数据，原样存入 TEXT 列 |
| `occurred_at` | datetime | 否 | 事件发生时间，缺省取当前时间 |

### 事件类型枚举

| 值 | 含义 |
|---|---|
| `task_started` | 任务开始 |
| `task_finished` | 任务完成 |
| `waiting_user` | 等待用户 |
| `error` | 发生错误 |
| `routine_triggered` | 例行任务触发 |
| `usage_update` | 用量更新 |

### 「等待我处理」payload 约定

当 `event_type = waiting_user` 时，payload 建议包含以下字段（看板会直接渲染）：

```json
{
  "question": "要不要把这篇文章发布到公众号？",
  "suggested_answers": ["发布", "先改一版", "暂不发布"],
  "deadline": "2026-12-30T18:00:00Z",
  "priority": "high",
  "chat_link": "grok://bot/xxx"
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `question` | string | 要问用户的问题，看板主标题 |
| `suggested_answers` | string[] | 建议选项，看板渲染成标签 |
| `deadline` | datetime | 截止时间，看板标红显示 |
| `priority` | string | `high` / `medium` / `low` |
| `chat_link` | string | 跳回 Bot 会话的链接 |

## 四、命令行上报客户端

`scripts/bot-report.js` 提供开箱可用的上报脚本：

```bash
# 状态快照
BOT_API_KEY=<密钥> node scripts/bot-report.js status \
  --bot-id research-bot --bot-name "调研助手" --status working \
  --task "正在整理竞品分析报告" --usage-percent 23.5 --team "内容组"

# 事件
BOT_API_KEY=<密钥> node scripts/bot-report.js event \
  --bot-id research-bot --event-type waiting_user \
  --title "需要确认发布内容" --summary "文章已写完，等待确认是否发布" \
  --payload '{"question":"要不要发布？","suggested_answers":["发布","暂不发布"],"priority":"high"}'
```

地址可由环境变量 `BOT_API_BASE` 覆盖（默认 `http://127.0.0.1:5000`）。

## 五、读取接口

供前端看板调用，需要登录态。

| 接口 | 参数 | 说明 |
|---|---|---|
| `GET /api/bot/status` | `bot_id`（可选）、`latest`（`1` 时每 Bot 只返回最新一条）、`limit`（默认 100） | 状态快照列表 |
| `GET /api/bot/event` | `bot_id`（可选）、`event_type`（可选）、`limit`（默认 50） | 事件流列表 |

`extra` 与 `payload` 读回时已由 JSON 字符串解析成对象。

## 六、落库结构

达梦数据库，两张表：

**bot_status_snapshot**（状态快照，历史行保留 7 天，写入时自动清理过期行）

| 列 | 类型 |
|---|---|
| `id` | INT IDENTITY 主键 |
| `bot_id` | VARCHAR(100) NOT NULL |
| `bot_name` | VARCHAR(200) NOT NULL |
| `status` | VARCHAR(50) NOT NULL |
| `current_task` | VARCHAR(500) |
| `last_active_at` | TIMESTAMP NOT NULL |
| `usage_tokens_week` | INT |
| `usage_percent` | DECIMAL(5,2) |
| `team` | VARCHAR(200) |
| `reported_at` | TIMESTAMP NOT NULL |
| `extra` | TEXT |

**bot_event**（事件流）

| 列 | 类型 |
|---|---|
| `id` | INT IDENTITY 主键 |
| `bot_id` | VARCHAR(100) NOT NULL |
| `event_type` | VARCHAR(50) NOT NULL |
| `title` | VARCHAR(500) NOT NULL |
| `summary` | VARCHAR(1000) |
| `payload` | TEXT |
| `occurred_at` | TIMESTAMP NOT NULL |
| `created_at` | TIMESTAMP DEFAULT CURRENT_TIMESTAMP |

索引：`bot_id + reported_at`、`bot_id + occurred_at`、`event_type + occurred_at`。

> **注意**：达梦数据库不执行 CHECK 约束，非法枚举值由应用层拦截（返回 400）。`usage_percent` 超出 `0~100` 同样在应用层拦截，避免达梦 DECIMAL 溢出报错。

## 七、初始化

```bash
# 建表（幂等，会先删后建）
NODE_OPTIONS=--openssl-legacy-provider node scripts/create-bot-tables.js
```

## 八、前端看板模块

| 优先级 | 模块 | 数据来源 |
|---|---|---|
| 高 | 顶部指标卡（工作中/等待我/异常/本周额度） | 最新状态快照聚合 |
| 高 | Bot 状态列表 | 最新状态快照 |
| 高 | 等待我处理队列 | 事件表过滤 `waiting_user` |
| 中 | 活动时间线 | 事件表按时间倒序 |
| 中 | 状态分布饼图 | 最新状态快照聚合 |
| 低 | 例行任务列表 | 事件表过滤 `routine_triggered` |
