'use client';

import { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  BOT_STATUS_CONFIG,
  BOT_STATUS_ORDER,
  BOT_STATUS_PIE_COLORS,
  BOT_EVENT_CONFIG,
  type BotStatus,
  type BotEventType,
} from '@/lib/bot-schema';

// ============================================================
// Bot 数据看板
// 数据来源：Bot 通过 /api/bot/status 与 /api/bot/event 上报 → 达梦库 → 本页读取
// ============================================================

interface BotSnapshot {
  id: number;
  bot_id: string;
  bot_name: string;
  status: string;
  current_task: string | null;
  last_active_at: string;
  usage_tokens_week: number | null;
  usage_percent: number | null;
  team: string | null;
  reported_at: string;
  extra: any;
}

interface BotEvent {
  id: number;
  bot_id: string;
  event_type: string;
  title: string;
  summary: string | null;
  payload: any;
  occurred_at: string;
  created_at: string;
}

const EVENT_LIMIT = 100;

export default function BotDashboardPage() {
  const router = useRouter();
  const [snapshots, setSnapshots] = useState<BotSnapshot[]>([]);
  const [events, setEvents] = useState<BotEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState('');
  const [hoveredStatus, setHoveredStatus] = useState<number | null>(null);
  const [eventFilter, setEventFilter] = useState<BotEventType | 'all'>('all');

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/');
      return;
    }
    fetchData(token);

    const updateTime = () => {
      setCurrentTime(
        new Date().toLocaleString('zh-CN', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          weekday: 'long',
          hour: '2-digit',
          minute: '2-digit',
        })
      );
    };
    updateTime();
    const timer = setInterval(updateTime, 60000);
    return () => clearInterval(timer);
  }, [router]);

  const fetchData = async (token: string) => {
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [snapRes, evtRes] = await Promise.all([
        fetch('/api/bot/status?latest=1&limit=200', { headers }),
        fetch(`/api/bot/event?limit=${EVENT_LIMIT}`, { headers }),
      ]);

      const snapJson = await snapRes.json();
      const evtJson = await evtRes.json();

      if (snapJson.success) setSnapshots(snapJson.data || []);
      if (evtJson.success) setEvents(evtJson.data || []);
    } catch (err) {
      console.error('获取 Bot 数据失败:', err);
    } finally {
      setLoading(false);
    }
  };

  // ---------- 派生数据 ----------

  // 状态分布（以最新快照为准）
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    BOT_STATUS_ORDER.forEach((s) => (counts[s] = 0));
    snapshots.forEach((s) => {
      if (counts[s.status] !== undefined) counts[s.status] += 1;
    });
    return counts;
  }, [snapshots]);

  const totalBots = snapshots.length;
  const workingCount = statusCounts.working || 0;
  const waitingCount = statusCounts.waiting_user || 0;
  const errorCount = statusCounts.error || 0;

  // 本周额度：各 Bot 用量占比的平均值（超出 100 视为超额，按 100 计）
  const usageAverage = useMemo(() => {
    const withUsage = snapshots.filter((s) => s.usage_percent !== null && s.usage_percent !== undefined);
    if (withUsage.length === 0) return 0;
    const sum = withUsage.reduce((acc, s) => acc + Math.min(Number(s.usage_percent), 100), 0);
    return sum / withUsage.length;
  }, [snapshots]);

  // 「等待我处理」队列：waiting_user 事件
  const waitingQueue = useMemo(
    () => events.filter((e) => e.event_type === 'waiting_user'),
    [events]
  );

  // 例行任务：routine_triggered 事件
  const routineEvents = useMemo(
    () => events.filter((e) => e.event_type === 'routine_triggered'),
    [events]
  );

  // 活动时间线：按事件类型筛选
  const timeline = useMemo(
    () =>
      eventFilter === 'all'
        ? events
        : events.filter((e) => e.event_type === eventFilter),
    [events, eventFilter]
  );

  // 饼图扇区
  const slices = useMemo(() => {
    const list = BOT_STATUS_ORDER.filter((s) => (statusCounts[s] || 0) > 0);
    const total = list.reduce((acc, s) => acc + statusCounts[s], 0);
    let startAngle = 0;
    return list.map((status, index) => {
      const count = statusCounts[status];
      const percent = total > 0 ? (count / total) * 100 : 0;
      const angle = (percent / 100) * 360;
      const slice = {
        index,
        status,
        label: BOT_STATUS_CONFIG[status].label,
        count,
        percent: Math.round(percent),
        color: BOT_STATUS_PIE_COLORS[index],
        path: describeArc(50, 50, 30, startAngle, startAngle + angle),
      };
      startAngle += angle;
      return slice;
    });
  }, [statusCounts]);

  const formatTime = (dateStr: string | null) => {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return '—';
    const diff = Date.now() - d.getTime();
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes} 分钟前`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} 天前`;
    return d.toLocaleDateString('zh-CN');
  };

  const statusOf = (status: string) =>
    BOT_STATUS_CONFIG[status as BotStatus] ?? {
      label: status,
      color: 'bg-gray-400',
      pie: '#94a3b8',
    };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 p-6">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="h-16 bg-gray-200 rounded-lg animate-pulse" />
          <div className="grid grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 bg-gray-200 rounded-lg animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* 顶部标题 */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">Bot 数据看板</h1>
            <p className="text-gray-400 mt-1">{currentTime}</p>
          </div>
          <div className="text-right">
            <div className="text-4xl font-bold text-gray-900">{totalBots}</div>
            <div className="text-gray-400 text-sm">Bot 总数</div>
          </div>
        </div>

        {/* 核心指标 */}
        <div className="grid grid-cols-4 gap-4">
          <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-blue-50 flex items-center justify-center">
                <span className="w-3 h-3 rounded-full bg-blue-500" />
              </div>
              <span className="text-gray-500 text-sm">工作中</span>
            </div>
            <div className="text-3xl font-bold text-gray-900">{workingCount}</div>
          </div>
          <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-yellow-50 flex items-center justify-center">
                <span className="w-3 h-3 rounded-full bg-yellow-500" />
              </div>
              <span className="text-gray-500 text-sm">等待我处理</span>
            </div>
            <div className="text-3xl font-bold text-gray-900">{waitingQueue.length}</div>
          </div>
          <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-red-50 flex items-center justify-center">
                <span className="w-3 h-3 rounded-full bg-red-500" />
              </div>
              <span className="text-gray-500 text-sm">异常</span>
            </div>
            <div className="text-3xl font-bold text-gray-900">{errorCount}</div>
          </div>
          <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-green-50 flex items-center justify-center">
                <span className="w-3 h-3 rounded-full bg-green-500" />
              </div>
              <span className="text-gray-500 text-sm">本周额度</span>
            </div>
            <div className="text-3xl font-bold text-gray-900">
              {usageAverage.toFixed(1)}
              <span className="text-lg text-gray-400 ml-1">%</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-6">
          {/* Bot 状态列表 */}
          <div className="col-span-2 bg-white border border-gray-200 rounded-xl shadow-sm">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-gray-900">Bot 状态列表</h2>
                <p className="text-xs text-gray-400 mt-1">
                  每个 Bot 取最近一次上报的快照，按上报时间倒序
                </p>
              </div>
              <span className="text-sm text-gray-400">{totalBots} 个 Bot</span>
            </div>

            {snapshots.length === 0 ? (
              <div className="p-10 text-center text-gray-400">
                暂无 Bot 上报数据。Bot 调用
                <code className="mx-1 px-1.5 py-0.5 bg-gray-100 rounded text-xs">
                  POST /api/bot/status
                </code>
                后即可显示。
              </div>
            ) : (
              <div className="divide-y">
                {snapshots.map((s) => {
                  const cfg = statusOf(s.status);
                  return (
                    <div
                      key={s.id}
                      className="px-5 py-3.5 hover:bg-gray-50 transition-colors flex items-center gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm text-gray-900 truncate">
                            {s.bot_name}
                          </span>
                          <span className="text-xs text-gray-400 font-mono truncate">
                            {s.bot_id}
                          </span>
                          {s.team && (
                            <span className="text-xs text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">
                              {s.team}
                            </span>
                          )}
                        </div>
                        {s.current_task && (
                          <p className="text-xs text-gray-500 mt-1 whitespace-pre-wrap line-clamp-2">
                            {s.current_task}
                          </p>
                        )}
                      </div>

                      <div className="w-28 shrink-0">
                        {s.usage_percent !== null && s.usage_percent !== undefined ? (
                          <>
                            <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                              <span>本周额度</span>
                              <span className="tabular-nums">
                                {Number(s.usage_percent).toFixed(0)}%
                              </span>
                            </div>
                            <Progress
                              value={Math.min(Number(s.usage_percent), 100)}
                              className="h-1.5"
                            />
                          </>
                        ) : (
                          <span className="text-xs text-gray-300">无用量数据</span>
                        )}
                      </div>

                      <div className="w-24 shrink-0 text-right">
                        <Badge className={cfg.color} variant="secondary">
                          {cfg.label}
                        </Badge>
                        <div className="text-xs text-gray-400 mt-1">
                          {formatTime(s.last_active_at)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 状态分布 + 等待我处理 */}
          <div className="space-y-6">
            {/* 状态分布饼图 */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
              <h2 className="font-semibold text-gray-900 mb-1">状态分布</h2>
              <p className="text-xs text-gray-400 mb-4">鼠标悬停查看各状态数量</p>

              {slices.length === 0 ? (
                <div className="text-center text-gray-400 text-sm py-8">暂无数据</div>
              ) : (
                <div className="flex items-center gap-5">
                  <div className="relative shrink-0">
                    <svg viewBox="0 0 100 100" className="w-28 h-28">
                      {slices.map((slice) => (
                        <path
                          key={slice.index}
                          d={slice.path}
                          fill={slice.color}
                          className="transition-all duration-200 cursor-pointer"
                          style={{
                            transform:
                              hoveredStatus === slice.index ? 'scale(1.05)' : 'scale(1)',
                            transformOrigin: '50px 50px',
                            filter:
                              hoveredStatus === slice.index ? 'brightness(1.1)' : 'none',
                          }}
                          onMouseEnter={() => setHoveredStatus(slice.index)}
                          onMouseLeave={() => setHoveredStatus(null)}
                        />
                      ))}
                      <circle cx="50" cy="50" r="25" fill="white" />
                    </svg>
                    {hoveredStatus !== null && slices[hoveredStatus] && (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="bg-white/95 px-3 py-2 rounded-lg shadow-lg border border-gray-200 text-center">
                          <div className="text-sm font-medium text-gray-800">
                            {slices[hoveredStatus].label}: {slices[hoveredStatus].count}
                          </div>
                          <div className="text-xs text-gray-500">
                            {slices[hoveredStatus].percent}%
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-1.5 min-w-0">
                    {slices.map((slice) => (
                      <div
                        key={slice.index}
                        className="flex items-center gap-2 text-sm cursor-default"
                        onMouseEnter={() => setHoveredStatus(slice.index)}
                        onMouseLeave={() => setHoveredStatus(null)}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="text-gray-600 truncate">{slice.label}</span>
                        <span className="ml-auto text-gray-400 tabular-nums">
                          {slice.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 等待我处理 */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm">
              <div className="px-5 py-4 border-b border-gray-100">
                <h2 className="font-semibold text-gray-900">等待我处理</h2>
                <p className="text-xs text-gray-400 mt-1">
                  Bot 提出问题、需要人工确认的事项
                </p>
              </div>

              {waitingQueue.length === 0 ? (
                <div className="p-8 text-center text-gray-400 text-sm">
                  暂无待处理事项
                </div>
              ) : (
                <div className="divide-y max-h-[380px] overflow-y-auto">
                  {waitingQueue.map((e) => {
                    const payload = e.payload || {};
                    return (
                      <div key={e.id} className="px-5 py-3.5 hover:bg-gray-50 transition-colors">
                        <div className="flex items-start gap-2">
                          <span className="w-2 h-2 mt-1.5 bg-yellow-500 rounded-full shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-gray-900">
                              {payload.question || e.title}
                            </p>
                            {e.summary && (
                              <p className="text-xs text-gray-500 mt-1 whitespace-pre-wrap">
                                {e.summary}
                              </p>
                            )}
                            {Array.isArray(payload.suggested_answers) &&
                              payload.suggested_answers.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 mt-2">
                                  {payload.suggested_answers.map((a: string) => (
                                    <span
                                      key={a}
                                      className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded"
                                    >
                                      {a}
                                    </span>
                                  ))}
                                </div>
                              )}
                            <div className="flex items-center gap-3 mt-2 text-xs text-gray-400">
                              <span>{e.bot_id}</span>
                              <span>{formatTime(e.occurred_at)}</span>
                              {payload.deadline && (
                                <span className="text-red-500">
                                  截止 {new Date(payload.deadline).toLocaleString('zh-CN')}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 活动时间线 */}
        <div className="bg-white border border-gray-200 rounded-xl shadow-sm">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-gray-900">活动时间线</h2>
              <p className="text-xs text-gray-400 mt-1">最近 {EVENT_LIMIT} 条事件</p>
            </div>
            <div className="flex gap-1.5">
              <Button
                size="sm"
                variant={eventFilter === 'all' ? 'default' : 'outline'}
                onClick={() => setEventFilter('all')}
              >
                全部
              </Button>
              {(['task_started', 'task_finished', 'waiting_user', 'error', 'routine_triggered', 'usage_update'] as BotEventType[]).map(
                (t) => (
                  <Button
                    key={t}
                    size="sm"
                    variant={eventFilter === t ? 'default' : 'outline'}
                    onClick={() => setEventFilter(t)}
                  >
                    {BOT_EVENT_CONFIG[t].label}
                  </Button>
                )
              )}
            </div>
          </div>

          {timeline.length === 0 ? (
            <div className="p-8 text-center text-gray-400 text-sm">暂无事件</div>
          ) : (
            <div className="divide-y max-h-[460px] overflow-y-auto">
              {timeline.map((e) => {
                const cfg = BOT_EVENT_CONFIG[e.event_type as BotEventType] ?? {
                  label: e.event_type,
                  color: 'bg-gray-400',
                };
                return (
                  <div key={e.id} className="px-5 py-3 flex items-start gap-3 hover:bg-gray-50">
                    <Badge className={cfg.color} variant="secondary">
                      {cfg.label}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-gray-900">{e.title}</p>
                      {e.summary && (
                        <p className="text-xs text-gray-500 mt-0.5 whitespace-pre-wrap">
                          {e.summary}
                        </p>
                      )}
                    </div>
                    <div className="text-xs text-gray-400 shrink-0 text-right">
                      <div>{e.bot_id}</div>
                      <div className="mt-0.5">{formatTime(e.occurred_at)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 例行任务（低优先级，折叠） */}
        {routineEvents.length > 0 && (
          <details className="bg-white border border-gray-200 rounded-xl shadow-sm">
            <summary className="px-5 py-4 cursor-pointer text-sm font-medium text-gray-700 select-none">
              例行任务触发记录（{routineEvents.length} 条）
            </summary>
            <div className="divide-y border-t border-gray-100">
              {routineEvents.map((e) => (
                <div key={e.id} className="px-5 py-3 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-900">{e.title}</p>
                    {e.summary && (
                      <p className="text-xs text-gray-500 whitespace-pre-wrap">{e.summary}</p>
                    )}
                  </div>
                  <span className="text-xs text-gray-400 shrink-0">{e.bot_id}</span>
                  <span className="text-xs text-gray-400 shrink-0 w-24 text-right">
                    {formatTime(e.occurred_at)}
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

// 生成饼图扇区路径
function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const x1 = cx + r * Math.cos(rad(startAngle));
  const y1 = cy + r * Math.sin(rad(startAngle));
  const x2 = cx + r * Math.cos(rad(endAngle));
  const y2 = cy + r * Math.sin(rad(endAngle));
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
}
