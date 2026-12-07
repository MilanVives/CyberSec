// Worker entry: /api/* goes to the single Game Durable Object, everything else is a static page.
import { Game, type Env } from './game-do';

export { Game };

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      const stub = env.GAME.get(env.GAME.idFromName('game'));
      return stub.fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
