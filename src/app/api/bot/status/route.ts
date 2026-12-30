import { NextResponse } from 'next/server';
import { query, execute } from '@/lib/dm-helper';
import { getUserFromToken } from '@/lib/auth';
import {
  checkBotKey,
  isBotStatus,
  toDate,
  clampText,
  parseJsonText,
  BOT_FIELD_LIMITS,
  BOT_SNAPSHOT_RETENTION_DAYS,
  BOT_STATUSES,
  type BotStatus,
} from '@/lib/bot-schema';

/**
 * Bot 状态快照上报
 * POST /api/bot/status
 *
 * 请求体（设计文档 3.1）：
 *   { bot_id, bot_name, status, current_task?, usage_tokens_week?, usage_percent?, team?, reported_at?, extra? }
 *
 * 鉴权：请求头 x-bot-key 必须等于服务端环境变量 BOT_API_KEY。
 * 落库：每次上报写入一行历史快照（便于用量按天统计），
 *       超过保留天数的旧行在写入时清理。
 */
export async function POST(request: Request) {
  const key = checkBotKey(request);
  if (!key.ok) {
    return NextResponse.json({ success: false, message: key.message }, { status: key.status });
  }

  try {
    const body = await request.json();

    const botId = clampText(body?.bot_id, BOT_FIELD_LIMITS.botId);
    const botName = clampText(body?.bot_name, BOT_FIELD_LIMITS.botName);
    if (!botId || !botId.trim()) {
      return NextResponse.json({ success: false, message: '缺少 bot_id' }, { status: 400 });
    }
    if (!botName || !botName.trim()) {
      return NextResponse.json({ success: false, message: '缺少 bot_name' }, { status: 400 });
    }
    if (!isBotStatus(body?.status)) {
      return NextResponse.json(
        { success: false, message: `status 非法，可选值：${BOT_STATUSES.join(' / ')}` },
        { status: 400 }
      );
    }
    const status = body.status as BotStatus;

    const reportedAt = toDate(body?.reported_at) ?? new Date();
    const lastActiveAt = toDate(body?.last_active_at) ?? reportedAt;

    // 用量：0~100，越界直接拒绝（达梦 DECIMAL(5,2) 溢出会报错，不静默截断）
    let usagePercent: number | null = null;
    if (body?.usage_percent !== undefined && body?.usage_percent !== null) {
      const n = Number(body.usage_percent);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        return NextResponse.json(
          { success: false, message: 'usage_percent 必须是 0~100 之间的数字' },
          { status: 400 }
        );
      }
      usagePercent = n;
    }

    let usageTokensWeek: number | null = null;
    if (body?.usage_tokens_week !== undefined && body?.usage_tokens_week !== null) {
      const n = Number(body.usage_tokens_week);
      if (!Number.isFinite(n) || n < 0) {
        return NextResponse.json(
          { success: false, message: 'usage_tokens_week 必须是非负数字' },
          { status: 400 }
        );
      }
      usageTokensWeek = Math.round(n);
    }

    const extra =
      body?.extra !== undefined && body?.extra !== null
        ? JSON.stringify(body.extra)
        : null;

    await execute(
      `INSERT INTO "bot_status_snapshot" (
        "bot_id", "bot_name", "status", "current_task", "last_active_at",
        "usage_tokens_week", "usage_percent", "team", "reported_at", "extra"
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        botId.trim(),
        botName.trim(),
        status,
        clampText(body?.current_task, BOT_FIELD_LIMITS.currentTask),
        lastActiveAt,
        usageTokensWeek,
        usagePercent,
        clampText(body?.team, BOT_FIELD_LIMITS.team),
        reportedAt,
        extra,
      ]
    );

    // 清理超出保留期的旧快照（每次上报顺带做一次，控制表体积）
    const cutoff = new Date(reportedAt.getTime() - BOT_SNAPSHOT_RETENTION_DAYS * 86400000);
    await execute(`DELETE FROM "bot_status_snapshot" WHERE "reported_at" < ?`, [cutoff]);

    return NextResponse.json({
      success: true,
      message: '状态快照已记录',
      data: { bot_id: botId.trim(), status, reported_at: reportedAt.toISOString() },
    });
  } catch (error) {
    console.error('上报 Bot 状态失败:', error);
    return NextResponse.json(
      {
        success: false,
        message: '上报 Bot 状态失败',
        error: error instanceof Error ? error.message : '未知错误',
      },
      { status: 500 }
    );
  }
}

/**
 * 读取状态快照（前端看板用）
 * GET /api/bot/status
 *
 * 查询参数：
 *   bot_id  —— 可选，只要某个 Bot
 *   latest  —— 1 时只返回每个 Bot 的最新一条
 *   limit   —— 返回条数上限，默认 100
 */
export async function GET(request: Request) {
  // 读取接口走用户登录态（看板需要登录才能看）
  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ success: false, message: '未提供认证信息' }, { status: 401 });
  }
  const user = await getUserFromToken(authHeader.substring(7));
  if (!user) {
    return NextResponse.json({ success: false, message: '无效的认证信息' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const botId = searchParams.get('bot_id');
    const latest = searchParams.get('latest') === '1';
    const limit = Math.min(Number(searchParams.get('limit') || 100) || 100, 1000);

    let rows: any[];
    if (latest) {
      // 每个 Bot 只取最新一条：不存在同 bot 更新的一行。
      // （不能用 id = (SELECT MAX(id) ...) —— 达梦 上该写法对同一 bot 的历史行会重复返回）
      rows = await query(
        `SELECT s.* FROM "bot_status_snapshot" s
         WHERE NOT EXISTS (
           SELECT 1 FROM "bot_status_snapshot" s2
           WHERE s2."bot_id" = s."bot_id"
             AND (s2."reported_at" > s."reported_at"
                  OR (s2."reported_at" = s."reported_at" AND s2."id" > s."id"))
         )
         ${botId ? 'AND s."bot_id" = ?' : ''}
         ORDER BY s."reported_at" DESC
         LIMIT ?`,
        botId ? [botId, limit] : [limit]
      );
    } else {
      rows = await query(
        `SELECT * FROM "bot_status_snapshot"
         ${botId ? 'WHERE "bot_id" = ?' : ''}
         ORDER BY "reported_at" DESC
         LIMIT ?`,
        botId ? [botId, limit] : [limit]
      );
    }

    const data = rows.map((r) => ({
      ...r,
      extra: parseJsonText(r.extra),
      usage_percent: r.usage_percent === null || r.usage_percent === undefined ? null : Number(r.usage_percent),
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('获取 Bot 状态失败:', error);
    return NextResponse.json(
      {
        success: false,
        message: '获取 Bot 状态失败',
        error: error instanceof Error ? error.message : '未知错误',
      },
      { status: 500 }
    );
  }
}
