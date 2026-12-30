// ============================================================
// Bot 数据看板 — 共享常量与校验
// 枚举值、中文标签、配色与入参校验集中在这里，
// API 路由与前端页面共用同一份定义，避免两边漂移。
// ============================================================

// Bot 当前状态
export const BOT_STATUSES = [
  'working',
  'idle',
  'waiting_user',
  'error',
  'done',
] as const;

export type BotStatus = (typeof BOT_STATUSES)[number];

// 事件类型
export const BOT_EVENT_TYPES = [
  'task_started',
  'task_finished',
  'waiting_user',
  'error',
  'routine_triggered',
  'usage_update',
] as const;

export type BotEventType = (typeof BOT_EVENT_TYPES)[number];

// 状态配色与中文标签（用户可见处一律中文）
export const BOT_STATUS_CONFIG: Record<
  BotStatus,
  { label: string; color: string; pie: string }
> = {
  working: { label: '工作中', color: 'bg-blue-500', pie: '#3b82f6' },
  idle: { label: '空闲', color: 'bg-gray-400', pie: '#94a3b8' },
  waiting_user: { label: '等待我', color: 'bg-yellow-500', pie: '#eab308' },
  error: { label: '异常', color: 'bg-red-500', pie: '#ef4444' },
  done: { label: '已完成', color: 'bg-green-500', pie: '#22c55e' },
};

// 状态展示顺序（与任务大屏的状态顺序习惯一致）
export const BOT_STATUS_ORDER: BotStatus[] = [
  'working',
  'waiting_user',
  'error',
  'done',
  'idle',
];

export const BOT_STATUS_PIE_COLORS: string[] = BOT_STATUS_ORDER.map(
  (s) => BOT_STATUS_CONFIG[s].pie
);

// 事件类型中文标签
export const BOT_EVENT_CONFIG: Record<BotEventType, { label: string; color: string }> = {
  task_started: { label: '任务开始', color: 'bg-blue-500' },
  task_finished: { label: '任务完成', color: 'bg-green-500' },
  waiting_user: { label: '等待我', color: 'bg-yellow-500' },
  error: { label: '发生错误', color: 'bg-red-500' },
  routine_triggered: { label: '例行触发', color: 'bg-purple-500' },
  usage_update: { label: '用量更新', color: 'bg-cyan-500' },
};

// 入参校验：达梦不执行 CHECK 约束，非法枚举值必须在这里挡掉
export function isBotStatus(value: unknown): value is BotStatus {
  return typeof value === 'string' && (BOT_STATUSES as readonly string[]).includes(value);
}

export function isBotEventType(value: unknown): value is BotEventType {
  return (
    typeof value === 'string' && (BOT_EVENT_TYPES as readonly string[]).includes(value)
  );
}

// 状态快照保留天数（超出部分在写入时清理）
export const BOT_SNAPSHOT_RETENTION_DAYS = 7;

// 字段长度上限（与建表 DDL 保持一致）
export const BOT_FIELD_LIMITS = {
  botId: 100,
  botName: 200,
  team: 200,
  currentTask: 500,
  eventTitle: 500,
  eventSummary: 1000,
};

// Bot 上报鉴权：请求头名与环境变量名
export const BOT_KEY_HEADER = 'x-bot-key';
export const BOT_KEY_ENV = 'BOT_API_KEY';

/**
 * 密钥校验结果。两个分支字段一致，调用方取值时不必先做类型收窄。
 */
export type BotKeyResult = {
  ok: boolean;
  status: number;
  message: string;
};

/**
 * 校验 Bot 上报请求的密钥。
 * 未配置 BOT_API_KEY 时一律拒绝（写入接口绝不能裸奔在公网端口上）。
 */
export function checkBotKey(request: Request): BotKeyResult {
  const expected = process.env[BOT_KEY_ENV];
  if (!expected) {
    return {
      ok: false,
      status: 503,
      message: `服务端未配置 ${BOT_KEY_ENV}，已拒绝上报请求`,
    };
  }
  const provided = request.headers.get(BOT_KEY_HEADER);
  if (!provided || provided !== expected) {
    return { ok: false, status: 401, message: '上报密钥无效' };
  }
  return { ok: true, status: 200, message: '校验通过' };
}

/** 安全解析 JSON 文本列（达梦 TEXT 读回来是字符串） */
export function parseJsonText(value: unknown): any | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return null;
  }
}

/** 把 ISO 字符串或时间戳转成 Date，失败返回 null */
export function toDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** 把任意入参裁剪到字符串长度上限 */
export function clampText(value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value);
  return s.length > max ? s.slice(0, max) : s;
}
