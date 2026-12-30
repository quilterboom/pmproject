#!/usr/bin/env node
/**
 * Bot 数据看板 — 建表脚本（达梦数据库）
 *
 * 用法：
 *   NODE_OPTIONS=--openssl-legacy-provider node scripts/create-bot-tables.js
 *
 * 说明：
 * - 达梦不执行 CHECK 约束，枚举值由应用层（src/lib/bot-schema.ts）校验。
 * - JSON 字段用 TEXT 存储，读回是字符串，由 dm-helper 的 LOB 解析路径还原。
 * - 幂等：表和索引都先删再建，重跑安全。
 */

const dm = require('dmdb');

const connectionString =
  process.env.DM_CONNECTION ||
  `dm://${process.env.DB_USER || 'SYSDBA'}:${process.env.DB_PASSWORD || 'SYSDBA000'}@${
    process.env.DB_HOST || '129.226.220.194'
  }:${process.env.DB_PORT || '5236'}`;

async function createBotTables() {
  let conn = null;
  try {
    conn = await dm.getConnection(connectionString);
    console.log('✓ 达梦数据库连接成功\n');

    console.log('1. 创建 Bot 状态快照表...');
    await conn.execute(`DROP TABLE IF EXISTS "bot_status_snapshot"`);
    await conn.execute(`
      CREATE TABLE "bot_status_snapshot" (
        "id" INT IDENTITY(1,1) PRIMARY KEY,
        "bot_id" VARCHAR(100) NOT NULL,
        "bot_name" VARCHAR(200) NOT NULL,
        "status" VARCHAR(50) NOT NULL,
        "current_task" VARCHAR(500),
        "last_active_at" TIMESTAMP NOT NULL,
        "usage_tokens_week" INT,
        "usage_percent" DECIMAL(5,2),
        "team" VARCHAR(200),
        "reported_at" TIMESTAMP NOT NULL,
        "extra" TEXT
      )
    `);
    console.log('  ✓ bot_status_snapshot');

    console.log('2. 创建 Bot 事件流表...');
    await conn.execute(`DROP TABLE IF EXISTS "bot_event"`);
    await conn.execute(`
      CREATE TABLE "bot_event" (
        "id" INT IDENTITY(1,1) PRIMARY KEY,
        "bot_id" VARCHAR(100) NOT NULL,
        "event_type" VARCHAR(50) NOT NULL,
        "title" VARCHAR(500) NOT NULL,
        "summary" VARCHAR(1000),
        "payload" TEXT,
        "occurred_at" TIMESTAMP NOT NULL,
        "created_at" TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('  ✓ bot_event');

    console.log('3. 创建索引...');
    await conn.execute(
      `CREATE INDEX idx_bot_status_bot_reported ON "bot_status_snapshot"("bot_id", "reported_at")`
    );
    console.log('  ✓ idx_bot_status_bot_reported (bot_id + reported_at)');
    await conn.execute(
      `CREATE INDEX idx_bot_event_bot_occurred ON "bot_event"("bot_id", "occurred_at")`
    );
    console.log('  ✓ idx_bot_event_bot_occurred (bot_id + occurred_at)');
    await conn.execute(
      `CREATE INDEX idx_bot_event_type_occurred ON "bot_event"("event_type", "occurred_at")`
    );
    console.log('  ✓ idx_bot_event_type_occurred (event_type + occurred_at)');

    console.log('\n✓ Bot 数据看板表结构创建完成');
  } catch (err) {
    console.error('✗ 失败:', err.message);
    process.exit(1);
  } finally {
    if (conn) await conn.close();
  }
}

createBotTables();
