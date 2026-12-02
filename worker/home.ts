import { Hono } from 'hono';
import { defaultLayout, sanitizeLayout } from '../src/home-layout';
import type { Bindings } from './lib';
import { requireCreator } from './character';

async function read(db: D1Database) {
  const row = await db.prepare('SELECT config FROM home_layout WHERE id = 1').first<{ config: string }>().catch(() => null);
  try { return sanitizeLayout(row ? JSON.parse(row.config) : defaultLayout); } catch { return defaultLayout; }
}

export const home = new Hono<{ Bindings: Bindings }>();
home.get('/', async c => c.json(await read(c.env.DB)));

export const homeStudio = new Hono<{ Bindings: Bindings }>();
homeStudio.get('/', requireCreator, async c => c.json(await read(c.env.DB)));
