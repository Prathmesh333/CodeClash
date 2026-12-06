import { judgeConfigured } from './judge';
import { arenaSuite } from '../../../packages/ai-arena';
import { practice } from './practice';
import { publicSeo, seoHead, prerenderFile } from '../../../packages/seo';
import { exportData, requestPrivacy } from './privacy';
import { requestEmail, verifyEmail } from './email-auth';
import { assert, ApiError, body, hash, json, localRequest, rateLimit, type Env } from './env';
import { cookie, currentUser, google, github, loginLocal, logout } from './auth';
import { testState } from './evidence';
import { playerProfile, searchPlayers } from './players';
import type { Game, User } from '../../../packages/shared/game';
export { MatchmakerDO } from './matchmaker';
export { MatchDO } from './match';
const application = {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    if (env.APP_ENV !== 'local' && url.origin !== env.APP_ORIGIN) {
      const canonical = new URL(env.APP_ORIGIN);
      canonical.pathname = url.pathname;
      canonical.search = url.search;
      return Response.redirect(canonical.toString(), 308);
    }
    try {
      if (!path.startsWith('/api/')) {
        if (/^\/(?:players|u\/[A-Za-z][A-Za-z0-9_]{2,19})\/$/.test(path))
          return Response.redirect(new URL(path.slice(0, -1) + url.search, url).toString(), 308);
        if (
          (path === '/players' || /^\/u\/[A-Za-z][A-Za-z0-9_]{2,19}$/.test(path)) &&
          ['GET', 'HEAD'].includes(req.method)
        ) {
          return env.ASSETS
            ? await env.ASSETS.fetch(new Request(new URL('/', url), req))
            : new Response('Start the Vite frontend on port 5173.');
        }
        const publicPages = Object.keys(publicSeo);
        const isDocument =
          publicPages.includes(path) ||
          path === '/app' ||
          path.startsWith('/app/') ||
          !path.split('/').pop()?.includes('.');
        if (isDocument) {
          const signedIn = await currentUser(req, env);
          if (['/', '/login', '/register'].includes(path) && signedIn)
            return Response.redirect(new URL('/app', url).toString(), 302);
          if (!publicPages.includes(path)) {
            if (!signedIn) return Response.redirect(new URL('/login', url).toString(), 302);
            if (path !== '/app') return Response.redirect(new URL('/app', url).toString(), 302);
          }
        }
        if (env.ASSETS && publicSeo[path])
          return await env.ASSETS.fetch(new Request(new URL(prerenderFile(path), url), req));
        if (env.ASSETS && path === '/app')
          return await env.ASSETS.fetch(new Request(new URL('/', url), req));
        const asset = env.ASSETS
          ? await env.ASSETS.fetch(req)
          : new Response('Start the Vite frontend on port 5173.');
        if (path.startsWith('/python-runtime/')) {
          const response = new Response(asset.body, asset);
          response.headers.set('Access-Control-Allow-Origin', '*');
          response.headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
          return response;
        }
        return asset;
      }
      if (path === '/api/ai-arena/manifest' && req.method === 'GET')
        return json({
          ...arenaSuite,
          submissionApi: null,
          verifiedJudge: false,
          durationsMinutes: [10, 15],
          scoring: '100 local sample points per problem; unverified',
        });
      if (req.method !== 'GET' || req.headers.get('Upgrade')) {
        const origin = req.headers.get('Origin');
        const allowed =
          origin === env.APP_ORIGIN ||
          (localRequest(req, env) &&
            ['http://localhost:5173', 'http://127.0.0.1:5173'].includes(origin ?? ''));
        assert(allowed, 403, 'ORIGIN_DENIED', 'Request origin is not allowed.');
      }
      if (['/api/auth/github', '/api/auth/google'].includes(path) && req.method === 'GET') {
        const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
        await rateLimit(env, 'oauth-ip:' + ip, 20, 600000);
        await rateLimit(env, 'oauth-global', 600, 600000);
      }
      if (path === '/api/health')
        return json({
          ok: true,
          environment: env.APP_ENV,
          judge: judgeConfigured(env) ? 'configured' : 'unavailable',
          local: localRequest(req, env),
          casual: env.CASUAL_WASM === 'true',
          ranked: env.PUBLIC_RANKED_BETA === 'true' && judgeConfigured(env),
          github: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
          google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
          email: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM),
        });
      // Read-only evidence for automated assertions; local environment and opt-in flag only.
      if (
        path === '/api/test/state' &&
        req.method === 'GET' &&
        env.APP_ENV === 'local' &&
        env.TEST_EVIDENCE === 'true' &&
        localRequest(req, env)
      )
        return await testState(env);
      if (path.startsWith('/api/test/'))
        return json({ code: 'NOT_FOUND', message: 'Not found.' }, 404);
      if (path === '/api/auth/local' && req.method === 'POST')
        return await loginLocal(req, env, (await body(req, 1024)).id);
      if (['/api/auth/github', '/api/auth/github/callback'].includes(path) && req.method === 'GET')
        return await github(req, env);
      if (['/api/auth/google', '/api/auth/google/callback'].includes(path) && req.method === 'GET')
        return await google(req, env);
      if (path === '/api/auth/email' && req.method === 'POST')
        return await requestEmail(req, env, (await body(req, 1024)).email);
      if (path === '/api/auth/email/verify' && ['GET', 'POST'].includes(req.method))
        return await verifyEmail(req, env);
      if (path === '/api/auth/logout' && req.method === 'POST') return await logout(req, env);
      if (path === '/api/players' && req.method === 'GET')
        return await searchPlayers(env, url.searchParams.get('q') ?? '');
      const publicPlayer = path.match(/^\/api\/players\/([^/]+)$/);
      if (publicPlayer && req.method === 'GET')
        return await playerProfile(env, publicPlayer[1]);
      const user = await currentUser(req, env);
      if (path === '/api/me')
        return json({
          user: user
            ? {
                id: user.id,
                username: user.username,
                bio: user.bio,
                avatar_color: user.avatar_color,
                profile_complete: user.profile_complete,
                rating: user.rating,
                wins: user.wins,
                losses: user.losses,
                draws: user.draws,
                games_played: user.games_played,
              }
            : null,
        });
      if (path === '/api/leaderboard') {
        assert(user, 401, 'AUTH_REQUIRED', 'Sign in to view the leaderboard.');
        const offset = Math.max(0, Math.min(10000, Number(url.searchParams.get('offset')) || 0));
        return json({
          players: (
            await env.DB.prepare(
              'SELECT id,username,avatar_color,rating,wins,losses,draws,games_played,public_profile FROM users WHERE profile_complete=1 AND games_played>0 ORDER BY rating DESC,id LIMIT 50 OFFSET ?',
            )
              .bind(offset)
              .all()
          ).results,
        });
      }
      assert(user, 401, 'AUTH_REQUIRED', 'Sign in to enter the arena.');
      if (req.method === 'POST' || req.headers.get('Upgrade'))
        await rateLimit(env, 'player:' + user.id, 60, 60000);
      if (path === '/api/practice' || path.startsWith('/api/practice/'))
        return await practice(req, env, user);
      if (path === '/api/presence' && req.method === 'GET') {
        assert(
          req.headers.get('Upgrade')?.toLowerCase() === 'websocket',
          426,
          'UPGRADE_REQUIRED',
          'WebSocket required.',
        );
        const headers = new Headers(req.headers);
        headers.set('X-Player', user.id);
        headers.set('X-Session-Expires', String(user.session_expires_at));
        return env.MATCHMAKER.get(env.MATCHMAKER.idFromName('alpha')).fetch(
          'https://queue/presence',
          { headers },
        );
      }
      if (path === '/api/privacy/export' && req.method === 'GET') {
        const offset = Number(url.searchParams.get('offset') ?? 0);
        assert(
          Number.isSafeInteger(offset) && offset >= 0,
          400,
          'INVALID_OFFSET',
          'Invalid export page.',
        );
        return await exportData(env, user, offset);
      }
      if (path === '/api/privacy/requests' && req.method === 'GET')
        return json({
          requests: (
            await env.DB.prepare(
              'SELECT id,kind,status,response,created_at FROM privacy_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 100',
            )
              .bind(user.id)
              .all()
          ).results,
        });
      if (path === '/api/privacy/requests' && req.method === 'POST')
        return await requestPrivacy(env, user, await body(req, 4096));
      if (path === '/api/profile' && req.method === 'POST')
        return await env.MATCHMAKER.get(env.MATCHMAKER.idFromName('alpha')).fetch(
          'https://queue/internal',
          {
            method: 'POST',
            body: JSON.stringify({
              action: 'update-profile',
              user,
              profile: await body(req, 2048),
            }),
          },
        );
      if (path === '/api/profile/activity' && req.method === 'GET')
        return await playerProfile(env, user.username, user.id);
      if (path === '/api/profile/visibility' && req.method === 'POST') {
        const { publicProfile } = await body(req, 1024);
        assert(typeof publicProfile === 'boolean', 400, 'INVALID_VISIBILITY', 'Choose public or private.');
        assert(
          !publicProfile || user.profile_complete === 1,
          409,
          'PROFILE_REQUIRED',
          'Choose a username before publishing your profile.',
        );
        await env.DB.prepare('UPDATE users SET public_profile=? WHERE id=?')
          .bind(Number(publicProfile), user.id)
          .run();
        return json({ publicProfile });
      }
      if (path === '/api/matches')
        return json({
          matches: (
            await env.DB.prepare(
              'SELECT m.*,p.public_json FROM matches m JOIN problems p ON m.problem_id=p.id WHERE (player_a=? OR player_b=?) AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 50',
            )
              .bind(user.id, user.id)
              .all()
          ).results.map((r) => ({
            ...r,
            problemTitle: JSON.parse(r.public_json as string).title,
            public_json: undefined,
          })),
        });
      if (path.startsWith('/api/matchmaking/')) {
        const action = path.split('/').pop()!;
        if (action === 'join')
          assert(
            user.profile_complete !== 0,
            409,
            'PROFILE_REQUIRED',
            'Choose your username before finding a match.',
          );
        assert(['join', 'leave', 'status'].includes(action), 404, 'NOT_FOUND', 'Not found.');
        assert(
          req.method === (action === 'status' ? 'GET' : 'POST'),
          405,
          'METHOD',
          'Method not allowed.',
        );
        let mode: 'casual' | 'ranked' | undefined;
        if (action === 'join') {
          const request = await body(req, 1024);
          assert(
            request.mode === undefined || request.mode === 'casual' || request.mode === 'ranked',
            400,
            'INVALID_MODE',
            'Choose casual or ranked matchmaking.',
          );
          if (request.mode === 'ranked' && env.CASUAL_WASM === 'true')
            assert(env.PUBLIC_RANKED_BETA === 'true', 503, 'RANKED_CLOSED', 'The ranked queue is closed.');
          mode = env.CASUAL_WASM === 'true' && request.mode !== 'ranked' ? 'casual' : 'ranked';
          if (mode === 'ranked' && env.APP_ENV !== 'local')
            assert(judgeConfigured(env), 503, 'JUDGE_UNAVAILABLE', 'The ranked judge is temporarily unavailable.');
        }
        if (mode === 'ranked' && env.RANKED_INVITE_ONLY === 'true') {
          const invited = await env.DB.prepare('SELECT 1 FROM ranked_beta_invites WHERE user_id=?')
            .bind(user.id)
            .first();
          assert(
            invited,
            403,
            'RANKED_INVITE_REQUIRED',
            'Ranked beta currently requires an invitation.',
          );
        }
        return await env.MATCHMAKER.get(env.MATCHMAKER.idFromName('alpha')).fetch('https://queue', {
          method: 'POST',
          body: JSON.stringify({ action, user, mode }),
        });
      }
      const match = path.match(
        /^\/api\/match\/([\w-]+)(?:\/(ready|run|submit|claim|forfeit|rematch|ws))?$/,
      );
      if (match) {
        const [, id, action] = match;
        assert(
          req.method === (!action || action === 'ws' ? 'GET' : 'POST'),
          405,
          'METHOD',
          'Method not allowed.',
        );
        const headers = new Headers(req.headers);
        headers.set('X-Player', user.id);
        headers.set('X-Session-Hash', await hash(cookie(req, 'rdsa_session')!));
        headers.set('X-Session-Expires', String(user.session_expires_at));
        const room = env.MATCHES.get(env.MATCHES.idFromName(id));
        const forwardedBody = req.method === 'GET' ? undefined : JSON.stringify(await body(req));
        const response = await room.fetch(
          new Request('https://room/' + (action ?? 'snapshot'), {
            method: req.method,
            headers,
            body: forwardedBody,
          }),
        );
        if (action === 'rematch' && response.ok) {
          const snapshot = (await response.clone().json()) as { rematchVotes: string[] };
          if (snapshot.rematchVotes.length === 2) {
            const game = (await (await room.fetch('https://room/internal')).json()) as Game;
            const players = await Promise.all(
              game.players.map((p) =>
                env.DB.prepare('SELECT * FROM users WHERE id=?').bind(p.id).first<User>(),
              ),
            );
            const result = await env.MATCHMAKER.get(env.MATCHMAKER.idFromName('alpha')).fetch(
              'https://queue',
              {
                method: 'POST',
                body: JSON.stringify({ action: 'rematch', user, players, sourceMatchId: id, sourceMode: game.mode }),
              },
            );
            if (result.ok) {
              const next = (await result.clone().json()) as { matchId: string };
              await room.fetch('https://room/rematch-created', {
                method: 'POST',
                body: JSON.stringify(next),
              });
            }
            return result;
          }
        }
        return response;
      }
      return json({ code: 'NOT_FOUND', message: 'Not found.' }, 404);
    } catch (error) {
      if (error instanceof ApiError)
        return json({ code: error.code, message: error.message }, error.status);
      const requestId = crypto.randomUUID();
      console.error(
        JSON.stringify({
          event: 'request_failed',
          requestId,
          path,
          error: error instanceof Error ? error.name : 'Unknown',
        }),
      );
      return json(
        { code: 'INTERNAL', message: 'Something went wrong. Please try again.', requestId },
        500,
      );
    }
  },
} satisfies ExportedHandler<Env>;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const response = await application.fetch(req, env);
    if (response.status === 101) return response;
    let protectedResponse = new Response(response.body, response);
    if (
      response.headers.get('Content-Type')?.includes('text/html') &&
      !response.headers.has('Content-Security-Policy') &&
      env.ASSETS
    ) {
      const nonce = crypto.randomUUID().replaceAll('-', '');
      const country = String(req.cf?.country ?? '');
      const excluded = new Set(
        'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO'.split(
          ' ',
        ),
      );
      const analytics =
        env.APP_ENV !== 'local' &&
        /^[a-f0-9]{32}$/.test(env.WEB_ANALYTICS_TOKEN ?? '') &&
        country &&
        !excluded.has(country);
      const beacon = analytics
        ? `<script defer nonce="${nonce}" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${env.WEB_ANALYTICS_TOKEN}"}'></script>`
        : '';
      let html = await response.text();
      const documentPath = new URL(req.url).pathname;
      if (documentPath === '/app' || documentPath === '/players' || documentPath.startsWith('/u/'))
        html = html
          .replace(/<!--prerender:start-->[\s\S]*?<!--prerender:end-->/, '')
          .replace(/<!--seo:start-->[\s\S]*?<!--seo:end-->/, seoHead(documentPath, env.APP_ORIGIN));
      html = html
        .replace('</body>', beacon + '</body>')
        .replace('<head>', `<head><meta name="csp-nonce" content="${nonce}">`)
        .replace(
          '<script type="application/ld+json">',
          `<script nonce="${nonce}" type="application/ld+json">`,
        );
      protectedResponse = new Response(html, response);
      protectedResponse.headers.delete('Content-Length');
      protectedResponse.headers.delete('ETag');
      const origin = new URL(req.url).origin;
      const socketOrigin = origin.replace(/^http/, 'ws');
      protectedResponse.headers.set(
        'Content-Security-Policy',
        `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval' blob: ${origin}/python-runtime/ https://static.cloudflareinsights.com/beacon.min.js; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ${socketOrigin} ${origin}/python-runtime/ https://cloudflareinsights.com/cdn-cgi/rum; worker-src 'self' blob:; frame-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'`,
      );
    }
    protectedResponse.headers.set('X-Content-Type-Options', 'nosniff');
    if (!protectedResponse.headers.has('Referrer-Policy'))
      protectedResponse.headers.set('Referrer-Policy', 'same-origin');
    protectedResponse.headers.set('X-Frame-Options', 'DENY');
    if (!protectedResponse.headers.has('Content-Security-Policy'))
      protectedResponse.headers.set(
        'Content-Security-Policy',
        "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
      );
    // Auth-dependent redirects and documents must never be shared by a cache.
    const path = new URL(req.url).pathname;
    if (env.RANKED_INVITE_ONLY === 'true')
      protectedResponse.headers.set('X-Robots-Tag', 'noindex, nofollow');
    else if (
      path.startsWith('/api/') ||
      path.startsWith('/app') ||
      path === '/players' ||
      path.startsWith('/u/') ||
      path.startsWith('/prerender/') ||
      ['/login', '/register'].includes(path)
    )
      protectedResponse.headers.set('X-Robots-Tag', 'noindex, follow');
    if (
      path.startsWith('/api/') ||
      (protectedResponse.status >= 300 && protectedResponse.status < 400) ||
      protectedResponse.headers.get('Content-Type')?.includes('text/html')
    )
      protectedResponse.headers.set('Cache-Control', 'no-store');
    protectedResponse.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (new URL(req.url).protocol === 'https:')
      protectedResponse.headers.set('Strict-Transport-Security', 'max-age=31536000');
    return protectedResponse;
  },
  async scheduled(_event: ScheduledController, env: Env) {
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at<?').bind(now),
      env.DB.prepare('DELETE FROM oauth_states WHERE expires_at<?').bind(now),
      env.DB.prepare('DELETE FROM email_login_links WHERE expires_at<?').bind(now),
      env.DB.prepare('DELETE FROM auth_rate_limits WHERE expires_at<?').bind(now),
    ]);
  },
} satisfies ExportedHandler<Env>;
