import { serve } from '@hono/node-server';
import type { Hono } from 'hono';
import type { AppEnv } from '../index.js';

export function listenForVerifierFixture(app: Hono<AppEnv>, port = 0) {
    return serve({ fetch: app.fetch, port, hostname: '127.0.0.1' });
}
