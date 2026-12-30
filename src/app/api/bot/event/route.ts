import { NextResponse } from 'next/server';
import { query, execute } from '@/lib/dm-helper';
import { getUserFromToken } from '@/lib/auth';
import {
  checkBotKey,
  isBotEventType,
  toDate,
  clampText,
  parseJsonText,
  BOT_FIELD_LIMITS,
  BOT_EVENT_TYPES,
  type BotEventType,
} from '@/lib/bot-schema';

/**
 * Bot 事件上报
 * POST /api/bot/event
 *
 * 请求体（设计文档 3.2）：
 *   { bot_id, event_type, title, summary?, payload?, occurred_at? }
 *
 * 鉴权：请求头 x-bot-key 必须等于服务端环境变量 BOT_API_KEY。
 */
export async function POST(request: Request) {
  const key = checkBotKey(request);
  if (!key.ok) {
    return NextResponse.json({ success: false, message: key.message }, { status: key.status });
  }

  try {
    const body = await request.json();

    const botId = clampText(body?.bot_id, BOT_FIELD_LIMITS.botId);
    if (!botId || !botId.trim()) {
      return NextResponse.json({ success: false, message: '缺少 bot_id' }, { status: 400 });
    }
    if (!isBotEventType(body?.event_type)) {
      return NextResponse.json(
        { success: false, message: `event_type 非法，可选值：${BOT_EVENT_TYPES.join(' / ')}` },
        { status: 400 }
      );
    }
    const eventType = body.event_type as BotEventType;

    const title = clampText(body?.title, BOT_FIELD_LIMITS.eventTitle);
    if (!title || !title.trim()) {
      return NextResponse.json({ success: false, message: '缺少 title' }, { status: 400 });
    }

    const occurredAt = toDate(body?.occurred_at) ?? new Date();
    const payload =
      body?.payload !== undefined && body?.payload !== null
        ? JSON.stringify(body.payload)
        : null;

    await execute(
      `INSERT INTO "bot_event" (
        "bot_id", "event_type", "title", "summary", "payload", "occurred_at"
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        botId.trim(),
        eventType,
        title.trim(),
        clampText(body?.summary, BOT_FIELD_LIMITS.eventSummary),
        payload,
        occurredAt,
      ]
    );

    return NextResponse.json({
      success: true,
      message: '事件已记录',
      data: { bot_id: botId.trim(), event_type: eventType, occurred_at: occurredAt.toISOString() },
    });
  } catch (error) {
    console.error('上报 Bot 事件失败:', error);
    return NextResponse.json(
      {
        success: false,
        message: '上报 Bot 事件失败',
        error: error instanceof Error ? error.message : '未知错误',
      },
      { status: 500 }
    );
  }
}

/**
 * 读取事件流（前端时间线 / 「等待我处理」队列用）
 * GET /api/bot/event
 *
 * 查询参数：
 *   bot_id      —— 可选，只要某个 Bot
 *   event_type  —— 可选，只要某类事件（如 waiting_user）
 *   limit       —— 返回条数上限，默认 50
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
    const eventType = searchParams.get('event_type');
    const limit = Math.min(Number(searchParams.get('limit') || 50) || 50, 500);

    const conditions: string[] = [];
    const params: any[] = [];
    if (botId) {
      conditions.push('"bot_id" = ?');
      params.push(botId);
    }
    if (eventType) {
      conditions.push('"event_type" = ?');
      params.push(eventType);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = await query(
      `SELECT * FROM "bot_event" ${where} ORDER BY "occurred_at" DESC LIMIT ?`,
      [...params, limit]
    );

    const data = rows.map((r) => ({ ...r, payload: parseJsonText(r.payload) }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('获取 Bot 事件失败:', error);
    return NextResponse.json(
      {
        success: false,
        message: '获取 Bot 事件失败',
        error: error instanceof Error ? error.message : '未知错误',
      },
      { status: 500 }
    );
  }
}
