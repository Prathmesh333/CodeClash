import { updateProfile, validateProfile } from './profile';
import { DurableObject } from 'cloudflare:workers';
import { compatible, terminal, type User, type Game } from '../../../packages/shared/game';
import { ApiError, assert, json, type Env } from './env';
import { judgeConfigured } from './judge';

type Ticket = {
  user: User;
  joinedAt: number;
  heartbeat: number;
  matchId?: string;
  problemId?: string;
  mode?: Game['mode'];
};
export class MatchmakerDO extends DurableObject<Env> {
  private statusWindows = new Map<string, { start: number; count: number }>();
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  private async broadcastPresence(excluded?: WebSocket) {
    const now = Date.now();
    const ids = new Set<string>();
    const sockets = this.ctx.getWebSockets().filter((ws) => ws !== excluded);
    if (!sockets.length) return;
    for (const ws of sockets) {
      const a = ws.deserializeAttachment() as { id: string; expires: number; connected: number };
      const seen = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? a.connected;
      if (a.expires <= now || now - seen > 180000) {
        ws.close(1000, 'Presence expired');
        continue;
      }
      ids.add(a.id);
    }
    const tickets = (await this.ctx.storage.get<Record<string, Ticket>>('tickets')) ?? {};
    const queued = { ranked: 0, casual: 0 };
    for (const ticket of Object.values(tickets)) {
      if (this.isWaiting(ticket, now)) queued[this.ticketMode(ticket)]++;
    }
    const message = JSON.stringify({
      online: ids.size,
      looking: queued.ranked + queued.casual,
      queued,
    });
    for (const ws of sockets) {
      try {
        const a = ws.deserializeAttachment();
        if (ids.has(a.id) && a.last !== message) {
          ws.send(message);
          ws.serializeAttachment({ ...a, last: message });
        }
      } catch {
        ws.close(1011, 'Connection unavailable');
      }
    }
  }
  private isWaiting(ticket: Ticket, now: number) {
    return !ticket.matchId && now - ticket.heartbeat <= 30000 && now - ticket.joinedAt < 120000;
  }
  private ticketMode(ticket: Ticket) {
    return ticket.mode === 'ranked' || ticket.mode === 'casual'
      ? ticket.mode
      : this.env.CASUAL_WASM === 'true' ? 'casual' : 'ranked';
  }
  async webSocketMessage(ws: WebSocket) {
    ws.close(1008, 'Unsupported message');
  }
  async webSocketClose(ws: WebSocket, code: number) {
    ws.close(code === 1005 || code === 1006 ? 1000 : code);
    await this.broadcastPresence(ws);
  }
  async webSocketError(ws: WebSocket) {
    ws.close(1011);
    await this.broadcastPresence(ws);
  }
  async fetch(req: Request) {
    if (new URL(req.url).pathname === '/presence') {
      const id = req.headers.get('X-Player');
      const expires = Number(req.headers.get('X-Session-Expires'));
      if (!id || expires <= Date.now() || !Number.isFinite(expires)) return json({}, 401);
      if (this.ctx.getWebSockets().length >= 1000 || this.ctx.getWebSockets(id).length >= 5)
        return json({ message: 'Too many connections.' }, 429);
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1], [id]);
      pair[1].serializeAttachment({ id, expires, connected: Date.now() });
      await this.broadcastPresence();
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    // Errors must be caught inside the callback: workerd does not route a rejected
    // blockConcurrencyWhile callback back to the awaiting request's try/catch.
    return this.ctx.blockConcurrencyWhile(async () => {
      try {
        const response = await this.queue(req);
        await this.broadcastPresence();
        return response;
      } catch (error) {
        if (error instanceof ApiError)
          return json({ code: error.code, message: error.message }, error.status);
        const requestId = crypto.randomUUID();
        console.error(
          JSON.stringify({
            event: 'queue_request_failed',
            requestId,
            error: error instanceof Error ? error.name : 'Unknown',
          }),
        );
        return json(
          { code: 'INTERNAL', message: 'Something went wrong. Please try again.', requestId },
          500,
        );
      }
    });
  }
  private async queue(req: Request) {
    const { action, user, players, sourceMatchId, profile, mode, sourceMode } = (await req.json()) as {
      action: string;
      profile?: unknown;
      user: User;
      players?: [User, User];
      sourceMatchId?: string;
      mode?: 'ranked' | 'casual';
      sourceMode?: Game['mode'];
    };
    if (action === 'status') {
      const now = Date.now();
      let window = this.statusWindows.get(user.id);
      if (!window || now - window.start >= 60000) {
        window = { start: now, count: 0 };
        this.statusWindows.delete(user.id);
        // Bound transient admission memory; room authority and tickets remain durable.
        if (this.statusWindows.size >= 1000)
          this.statusWindows.delete(this.statusWindows.keys().next().value!);
        this.statusWindows.set(user.id, window);
      }
      assert(++window.count <= 60, 429, 'RATE_LIMITED', 'Wait before checking matchmaking again.');
    }
    const tickets = (await this.ctx.storage.get<Record<string, Ticket>>('tickets')) ?? {};
    if (action === 'update-profile') {
      const next = validateProfile(profile);
      const ticket = tickets[user.id];
      if (next.username !== user.username && ticket) {
        if (!ticket.matchId)
          throw new ApiError(
            409,
            'QUEUED',
            'Leave the matchmaking queue before changing your username.',
          );
        const room = await this.env.MATCHES.get(this.env.MATCHES.idFromName(ticket.matchId)).fetch(
          'https://room/internal',
        );
        const game = (await room.json()) as Game;
        if (!terminal(game) || !game.settled)
          throw new ApiError(
            409,
            'MATCH_ACTIVE',
            'Finish your current match before changing your username.',
          );
      }
      return await updateProfile(this.env, user.id, next);
    }
    if (action === 'rematch-status' && sourceMatchId)
      return json({ matchId: await this.ctx.storage.get<string>('rematch:' + sourceMatchId) });
    if (action === 'rematch' && players && sourceMatchId) {
      const existing = await this.ctx.storage.get<string>('rematch:' + sourceMatchId);
      if (existing) {
        await this.recover(tickets, existing);
        return json({ matchId: existing });
      }
      for (const p of players) {
        const t = tickets[p.id];
        if (t?.matchId) {
          const r = await this.env.MATCHES.get(this.env.MATCHES.idFromName(t.matchId)).fetch(
            'https://room/internal',
          );
          const g = (await r.json()) as Game;
          if (!terminal(g) || !g.settled)
            return json({ code: 'BUSY', message: 'A player is already in a match.' }, 409);
        } else if (t) return json({ code: 'BUSY', message: 'A player is already queued.' }, 409);
      }
      const id = crypto.randomUUID();
      const rematchMode = sourceMode === 'casual' ? 'casual' : 'unrated';
      if (rematchMode === 'unrated' && this.env.APP_ENV !== 'local')
        assert(judgeConfigured(this.env), 503, 'JUDGE_UNAVAILABLE', 'The server judge is temporarily unavailable.');
      // Public beta rematches stay in the bounded ranked queue. Casual rematches
      // and pre-existing ranked-only deployments keep their existing behavior.
      assert(
        this.env.CASUAL_WASM !== 'true' || rematchMode === 'casual',
        409,
        'REMATCH_CLOSED',
        'Join matchmaking for another ranked duel.',
      );
      const problem = await this.pickProblem(
        players[0].id,
        players[1].id,
        (players[0].rating + players[1].rating) / 2,
      );
      if (!problem)
        return json(
          { code: 'NO_PROBLEM', message: 'No unseen problems remain for this pair.' },
          409,
        );
      for (const p of players)
        tickets[p.id] = {
          user: p,
          joinedAt: Date.now(),
          heartbeat: Date.now(),
          matchId: id,
          problemId: problem,
          mode: rematchMode,
        };
      assert(
        Object.keys(tickets).length <= 200 &&
          new TextEncoder().encode(JSON.stringify(tickets)).length < 96000,
        503,
        'QUEUE_FULL',
        'The arena is busy. Try again shortly.',
      );
      await this.ctx.storage.put({ tickets: tickets, ['rematch:' + sourceMatchId]: id });
      await this.ctx.storage.setAlarm(Date.now() + 1000);
      await this.create(
        id,
        players,
        problem,
        rematchMode,
      );
      return json({ matchId: id });
    }
    const previous = tickets[user.id];
    if (previous?.matchId) {
      await this.recover(tickets, previous.matchId);
      const res = await this.env.MATCHES.get(this.env.MATCHES.idFromName(previous.matchId)).fetch(
        'https://room/internal',
      );
      const game = (await res.json()) as Game;
      if (!terminal(game) || !game.settled)
        return json({ state: 'MATCHED', matchId: previous.matchId });
      delete tickets[user.id];
    }
    const now = Date.now();
    for (const [id, t] of Object.entries(tickets))
      if (!t.matchId && !this.isWaiting(t, now))
        delete tickets[id];
    if (action === 'leave') delete tickets[user.id];
    const defaultMode = this.env.CASUAL_WASM === 'true' ? 'casual' : 'ranked';
    const ticketMode = (ticket: Ticket) => this.ticketMode(ticket);
    if (action === 'join' && mode === 'ranked' && this.env.PARTIAL_SCORING === 'true' && !tickets[user.id]) {
      const eligible = await this.pickProblem(user.id, user.id, user.rating, true);
      assert(eligible, 409, 'NO_PROBLEM', 'You have seen every problem in the ranked beta. Casual duels and practice are available.');
    }
    if (action === 'join' && !previous?.matchId && tickets[user.id] && mode)
      assert(ticketMode(tickets[user.id]) === mode, 409, 'ALREADY_QUEUED', 'Cancel your current search before changing modes.');
    if (action === 'join' && !tickets[user.id]) {
      assert(
        Object.keys(tickets).length < 200,
        503,
        'QUEUE_FULL',
        'The arena is busy. Try again shortly.',
      );
      assert(
        new TextEncoder().encode(JSON.stringify(tickets)).length +
          new TextEncoder().encode(JSON.stringify(user)).length <
          96000,
        503,
        'QUEUE_FULL',
        'The arena is busy. Try again shortly.',
      );
      tickets[user.id] = { user, joinedAt: now, heartbeat: now, mode: mode ?? defaultMode };
      assert(
        new TextEncoder().encode(JSON.stringify(tickets)).length < 96000,
        503,
        'QUEUE_FULL',
        'The arena is busy. Try again shortly.',
      );
    }
    if (tickets[user.id]) tickets[user.id].heartbeat = now;
    // Persist membership before any external room creation. Recovery reuses its ID.
    await this.ctx.storage.put('tickets', tickets);
    const waiting = Object.values(tickets)
      .filter((t) => !t.matchId)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    for (let i = 0; i < waiting.length; i++) {
      const a = waiting[i];
      if (a.matchId) continue;
      const matchMode = ticketMode(a);
      if (matchMode === 'ranked' && this.env.CASUAL_WASM === 'true' &&
          (this.env.PUBLIC_RANKED_BETA !== 'true' ||
            (this.env.APP_ENV !== 'local' && !judgeConfigured(this.env))))
        continue;
      for (let j = i + 1; j < waiting.length; j++) {
        const b = waiting[j];
        if (
          b.matchId ||
          ticketMode(b) !== matchMode ||
          !compatible(
            { rating: a.user.rating, joinedAt: a.joinedAt },
            { rating: b.user.rating, joinedAt: b.joinedAt },
            now,
          )
        )
          continue;
        const recent = await this.env.DB.prepare(
          'SELECT id FROM matches WHERE created_at>? AND ((player_a=? AND player_b=?) OR (player_a=? AND player_b=?)) LIMIT 1',
        )
          .bind(now - 300000, a.user.id, b.user.id, b.user.id, a.user.id)
          .first();
        if (recent) continue;
        const problem = await this.pickProblem(
          a.user.id,
          b.user.id,
          (a.user.rating + b.user.rating) / 2,
          matchMode === 'ranked',
        );
        if (!problem) continue;
        const id = crypto.randomUUID();
        a.matchId = id;
        b.matchId = id;
        a.problemId = problem;
        b.problemId = problem;
        a.mode = b.mode = matchMode;
        await this.ctx.storage.put('tickets', tickets);
        await this.create(id, [a.user, b.user], problem, a.mode);
        break;
      }
    }
    await this.ctx.storage.put('tickets', tickets);
    await this.ctx.storage.setAlarm(now + 10000);
    const ticket = tickets[user.id];
    return json(
      ticket?.matchId
        ? { state: 'MATCHED', matchId: ticket.matchId }
        : ticket
          ? {
              state: 'QUEUED',
              mode: ticketMode(ticket),
              joinedAt: ticket.joinedAt,
              waiting: Object.values(tickets).filter((t) => !t.matchId && ticketMode(t) === ticketMode(ticket)).length,
            }
          : { state: 'IDLE' },
    );
  }
  async pickProblem(a: string, b: string, rating: number, ranked = false) {
    const p = await this.env.DB.prepare(
      "SELECT id FROM problems WHERE status='active' AND COALESCE(json_extract(public_json, '$.matchEligible'),1)=1 AND (?=0 OR EXISTS (SELECT 1 FROM ranked_suites WHERE problem_id=problems.id AND problem_version=problems.version AND scoring_version=1)) AND id NOT IN (SELECT problem_id FROM exposure WHERE user_id IN (?,?)) ORDER BY CASE WHEN json_extract(public_json, '$.difficulty')=? THEN 0 ELSE 1 END, RANDOM() LIMIT 1",
    )
      .bind(ranked && this.env.PARTIAL_SCORING === 'true' ? 1 : 0, a, b, rating < 1400 ? 'Easy' : 'Medium')
      .first<{ id: string }>();
    return p?.id;
  }
  async create(id: string, players: [User, User], problemId: string, mode: string) {
    const r = await this.env.MATCHES.get(this.env.MATCHES.idFromName(id)).fetch(
      'https://room/init',
      { method: 'POST', body: JSON.stringify({ id, players, problemId, mode }) },
    );
    if (!r.ok) throw new Error('Room initialization failed');
  }
  async recover(tickets: Record<string, Ticket>, id: string) {
    const pair = Object.values(tickets).filter((t) => t.matchId === id);
    if (pair.length === 2)
      await this.create(
        id,
        [pair[0].user, pair[1].user],
        pair[0].problemId!,
        pair[0].mode ?? 'ranked',
      );
  }
  async alarm() {
    await this.ctx.blockConcurrencyWhile(async () => {
      // Catch inside the callback: a rejected gate never reaches an awaiting try/catch.
      try {
        const tickets = (await this.ctx.storage.get<Record<string, Ticket>>('tickets')) ?? {};
        const now = Date.now();
        for (const [id, t] of Object.entries(tickets)) {
          if (!t.matchId && (now - t.heartbeat > 30000 || now - t.joinedAt >= 120000))
            delete tickets[id];
          if (t.matchId) {
            await this.recover(tickets, t.matchId);
            const response = await this.env.MATCHES.get(
              this.env.MATCHES.idFromName(t.matchId),
            ).fetch('https://room/internal');
            const g = (await response.json()) as Game;
            if (terminal(g) && g.settled) delete tickets[id];
          }
        }
        await this.ctx.storage.put('tickets', tickets);
        await this.broadcastPresence();
        if (Object.keys(tickets).length) await this.ctx.storage.setAlarm(now + 10000);
      } catch (error) {
        console.error(
          JSON.stringify({
            event: 'queue_alarm_failed',
            error: error instanceof Error ? error.name : 'Unknown',
          }),
        );
        await this.ctx.storage.setAlarm(Date.now() + 3000);
      }
    });
  }
}
