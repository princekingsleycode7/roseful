import type { IncomingMessage, ServerResponse } from 'node:http';
import { getExpressApp } from '../server.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = await getExpressApp();
    return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    console.error('Vercel API handler error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'Server failed to initialize. Check Vercel Function logs for details.',
        })
      );
    }
  }
}
