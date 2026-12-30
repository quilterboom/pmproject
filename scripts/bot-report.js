#!/usr/bin/env node
/**
 * Bot 上报客户端（命令行版）
 *
 * 用途：Bot 侧定时/事件触发时调用本脚本，把状态与事件上报到任务管理系统的看板接口。
 * 认证：请求头 x-bot-key，值取自环境变量 BOT_API_KEY（或用 --key 指定）。
 *
 * 用法：
 *   # 状态快照（建议 1~5 分钟一次）
 *   node scripts/bot-report.js status \
 *     --bot-id research-bot --bot-name "调研助手" --status working \
 *     --task "正在整理竞品分析报告" --usage-percent 23.5 --team "内容组"
 *
 *   # 事件（发生即报）
 *   node scripts/bot-report.js event \
 *     --bot-id research-bot --event-type waiting_user \
 *     --title "需要确认发布内容" --summary "文章已写完，等待确认是否发布" \
 *     --payload '{"question":"要不要把这篇文章发布到公众号？","suggested_answers":["发布","先改一版","暂不发布"],"priority":"high"}'
 *
 *   # 用量更新（单独一条用量事件）
 *   node scripts/bot-report.js event --bot-id research-bot --event-type usage_update \
 *     --title "本周用量更新" --payload '{"usage_tokens_week":120000,"usage_percent":23.5}'
 */

const BASE_URL = process.env.BOT_API_BASE || 'http://127.0.0.1:5000';
const API_KEY = process.env.BOT_API_KEY || '';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      args[key] = 'true';
    } else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

async function post(path, body, key) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-bot-key': key,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const args = parseArgs(argv.slice(1));
  const key = args.key || API_KEY;

  if (!cmd || !['status', 'event'].includes(cmd)) {
    console.error('用法: node scripts/bot-report.js <status|event> [--参数 值 ...]');
    console.error('示例: node scripts/bot-report.js status --bot-id b1 --bot-name "调研助手" --status working');
    process.exit(1);
  }
  if (!key) {
    console.error('缺少上报密钥：请设置环境变量 BOT_API_KEY 或用 --key 指定');
    process.exit(1);
  }

  if (cmd === 'status') {
    if (!args['bot-id'] || !args['bot-name'] || !args.status) {
      console.error('缺少必填参数：--bot-id / --bot-name / --status');
      process.exit(1);
    }
    const body = {
      bot_id: args['bot-id'],
      bot_name: args['bot-name'],
      status: args.status,
      current_task: args.task || undefined,
      usage_tokens_week: args['usage-tokens-week'] ? Number(args['usage-tokens-week']) : undefined,
      usage_percent: args['usage-percent'] ? Number(args['usage-percent']) : undefined,
      team: args.team || undefined,
      reported_at: new Date().toISOString(),
    };
    const { status, json } = await post('/api/bot/status', body, key);
    console.log(status === 200 ? `✓ 状态已上报（${json.data?.status || ''}）` : `✗ 上报失败 HTTP ${status}: ${json.message || json.raw}`);
    process.exit(status === 200 ? 0 : 1);
  }

  // event
  if (!args['bot-id'] || !args['event-type'] || !args.title) {
    console.error('缺少必填参数：--bot-id / --event-type / --title');
    process.exit(1);
  }
  let payload;
  if (args.payload) {
    try {
      payload = JSON.parse(args.payload);
    } catch (e) {
      console.error('--payload 不是合法 JSON:', e.message);
      process.exit(1);
    }
  }
  const body = {
    bot_id: args['bot-id'],
    event_type: args['event-type'],
    title: args.title,
    summary: args.summary || undefined,
    payload,
    occurred_at: new Date().toISOString(),
  };
  const { status, json } = await post('/api/bot/event', body, key);
  console.log(status === 200 ? `✓ 事件已上报（${json.data?.event_type || ''}）` : `✗ 上报失败 HTTP ${status}: ${json.message || json.raw}`);
  process.exit(status === 200 ? 0 : 1);
}

main().catch((err) => {
  console.error('✗ 上报异常:', err.message);
  process.exit(1);
});
