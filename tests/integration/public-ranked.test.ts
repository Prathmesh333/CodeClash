import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { startArena, type Arena } from './harness.ts';

let arena: Arena;
before(async () => {
  arena = await startArena(true, true);
}, { timeout: 180000 });
after(async () => arena?.stop());

it('keeps ranked beta and casual entries in their own queues', async () => {
  const [ranked, casual, casualPeer] = await Promise.all(
    ['alice', 'bob', 'cora'].map((id) => arena.signIn(id)),
  );
  const rankedJoin = await arena.call(ranked, '/matchmaking/join', { mode: 'ranked' });
  assert.equal(rankedJoin.body.state, 'QUEUED');
  assert.equal(rankedJoin.body.mode, 'ranked');
  const differentMode = await arena.call(ranked, '/matchmaking/join', { mode: 'casual' });
  assert.equal(differentMode.body.code, 'ALREADY_QUEUED');

  const casualJoin = await arena.call(casual, '/matchmaking/join', {});
  assert.equal(casualJoin.body.state, 'QUEUED');
  assert.equal(casualJoin.body.waiting, 1);
  const pair = await arena.call(casualPeer, '/matchmaking/join', { mode: 'casual' });
  assert.equal(pair.body.state, 'MATCHED');
  const snapshot = await arena.call(casual, '/match/' + pair.body.matchId);
  assert.equal(snapshot.body.mode, 'casual');
  assert.equal((await arena.call(ranked, '/matchmaking/status')).body.state, 'QUEUED');
  assert.equal((await arena.call(ranked, '/matchmaking/leave', {})).body.state, 'IDLE');
});

it('starts a fifth ranked room without waiting for the first four to finish', async () => {
  const players = await Promise.all(Array.from({ length: 10 }, (_, index) =>
    arena.signIn('player-' + String(index + 1).padStart(2, '0'))));
  const rooms = await Promise.all(players.map(async (player) => {
    let ticket = (await arena.call(player, '/matchmaking/join', { mode: 'ranked' })).body;
    const deadline = Date.now() + 15_000;
    while (!ticket.matchId && Date.now() < deadline) {
      await pause(350);
      ticket = (await arena.call(player, '/matchmaking/status')).body;
    }
    assert.equal(ticket.state, 'MATCHED');
    await arena.call(player, '/match/' + ticket.matchId + '/ready', {});
    return ticket.matchId;
  }));
  assert.equal(new Set(rooms).size, 5);
  const roomState = (await arena.call(null, '/test/state')).body;
  assert.equal(roomState.matches.filter((match: { id: string; finished_at: number | null }) =>
    rooms.includes(match.id) && match.finished_at === null).length, 5);
});
