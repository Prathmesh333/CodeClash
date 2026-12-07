import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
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
