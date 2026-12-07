# Vercel judge pilot

The authenticated `POST /api/execute` function implements the same job and verdict
contract as the existing judge binding. It runs one disposable sandbox per
submission and places each case in a fresh Python process. The Python launcher
reads one case through stdin. The judge runner holds expected outputs outside
that process and omits private output from the API response.

The endpoint authenticates the Worker, bounds the request stream and validates
the submission and test groups before creating a sandbox.

## Configuration

- Link this directory to a dedicated Vercel project. From the repository root,
  run `node --env-file=apps/vercel-judge/.env.local apps/vercel-judge/prepare.mjs`
  after installing the pinned dependencies in this directory.
- Set `JUDGE_SNAPSHOT_ID` to the snapshot printed by that command. Set
  `JUDGE_SHARED_SECRET` to a generated random secret in Vercel and the Worker.
- Apply D1 migration `0009_judge_admission.sql` to the Worker environment.
  Set `JUDGE_URL` to the HTTPS function URL including `/api/execute`, and enable
  `JUDGE_ENABLED`. The existing private `JUDGE` binding takes precedence if present.
- The Worker admits up to 10 active jobs and 20 starts in a rolling minute.
  Jobs that cannot start remain pending in their match room. A deferred job
  does not spend a judge attempt. An eligible submission delayed by capacity
  gets up to six minutes of resolution time after play stops. A persistent
  judge failure or queue timeout ends the match without a rating change.

Use `smoke.mjs` against the pilot snapshot before enabling it for a live environment.
The smoke script also needs the shared secret and the snapshot ID in its
environment. Verify a full rated duel on isolated data before enabling public
ranked play.

## Partial scoring pilot

Apply migrations `0010_submission_scores.sql` and `0011_ranked_pilot.sql` before
enabling `PARTIAL_SCORING=true` on an isolated Worker. Populate `ranked_suites`
in D1 with the private test groups for each eligible problem version. Keep the
inputs and expected outputs out of source control, deployment logs and browser
assets. Keep each published suite immutable while matches can still use it.

The separate `wrangler.judge-staging.jsonc` configuration points to its own D1
database. Apply migrations and publish there with the following commands.

```sh
pnpm exec wrangler d1 migrations apply DB --remote --config apps/worker/wrangler.judge-staging.jsonc
pnpm build
pnpm exec wrangler deploy --config apps/worker/wrangler.judge-staging.jsonc
pnpm exec wrangler secret put JUDGE_SHARED_SECRET --config apps/worker/wrangler.judge-staging.jsonc
```

Add the test accounts' user IDs to `ranked_beta_invites`. Staging currently
uses provisioned test sessions. GitHub and Google sign-in require their own
callback settings and credentials on the staging host before inviting people.

Each submission earns 30 points for small inputs, 30 for edge cases, and 40
for full constraints. Every case in a group must pass. The first full solve
still wins. At the deadline, compare each player's best eligible submission.
A positive tie is a draw, and two zero scores give no rating change. An
unresolved judge failure can still end the match without a rating change.

Only group verdicts and totals are stored with the submission and sent to its
owner. Actual inputs and outputs stay private. Rebuild the Vercel snapshot
with `prepare.mjs` when changing the batch runner.

## Release evidence

- The staged judge awarded 100 points to the reference solution for each of
  the three pilot problems. Signal pair's brute-force solution earned 60 points
  and timed out on the full-constraints group.
- A hosted burst completed four Python submissions across two ranked matches.
  D1 recorded two rated settlements, four rating events and zero active leases.
- Three local rounds each ran 100 players and 50 concurrent matches with a
  simulated judge. The run reconciled 300 distinct submissions and 300 rating
  events. All recorded correctness checks passed. Local REST p95 was 4.97 seconds
  under this workload.

The [release gate](../../Ranked-DSA-Docs/docs/10-load-capacity-testing.md)
requires repeated hosted runs with the real judge and a normal-clock soak.
The current 20-starts-per-minute admission cap and the three-problem pilot
bank cannot support that workload as configured. Ranked and casual rooms start
independently of sandbox admission. The 100-player hosted gate measures the
capacity and latency that players actually experience.

To close ranked matchmaking while preserving casual play, deploy the live
Worker with `PUBLIC_RANKED_BETA=false`. Keep the judge enabled while active
ranked rooms finish.
