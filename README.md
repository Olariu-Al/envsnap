# envsnap

**Version control for `.env` files, kept in a [1Claw](https://1claw.co) vault.** Push a `.env`, see what changed
between versions, roll back a bad change, and run your app straight from the vault. envsnap talks about **key
names**, never values: `log`, `diff` and `push` print `+ SENTRY_DSN`, `- DEBUG`, `~ DATABASE_URL`, and nothing else.

![envsnap demo: push two versions, log, diff, run without a .env file, roll back](docs/demo.gif)

## How 1Claw is used

| 1Claw feature | Where | Endpoint |
|---|---|---|
| The whole `.env` stored as one `env_bundle` secret, encrypted in the vault | `store()` in `src/envsnap.ts` | `PUT /v1/vaults/:id/secrets/envsnap/<project>` |
| **Secret versions**: every push is a new version; history is never rewritten | `push`, `rollback` | same `PUT` (1Claw bumps the version) |
| **Per-version metadata**: the key names of each version, so `log` needs no decryption | `history()` | `GET /v1/vaults/:id/secret-versions/envsnap/<project>` |
| Read any old version for `diff`, `rollback` and `run --version` | `version()` | `GET /v1/vaults/:id/secret-version/envsnap/<project>/:v` |
| Just-in-time env for your app: `run` fetches the bundle right before it starts the command | `run()` | `GET /v1/vaults/:id/secrets/envsnap/<project>` |
| Scoped agent: pinned to one vault, read+write on `envsnap/**` only, 300 s token TTL | setup below | `ocv_` key → `POST /v1/auth/agent-token` |
| 402 = stop, never retried | `must()` | any |

## Commands

```text
envsnap push [file]                     store ./.env (or file) as a new version; skipped if unchanged
envsnap log                             versions, newest first, with keys added/removed (metadata only)
envsnap diff <a> [b]                    added / removed / changed key names between versions (b = latest)
envsnap rollback <v>                    make version v the latest again, as a new version
envsnap run [--version N] -- <cmd>      run cmd with the bundle as env vars; no file is written
--project <name>                        defaults to the current folder's name (bundle path envsnap/<name>)
```

- `log` reads only metadata: no secret is decrypted to show history. `diff` decrypts the two versions in memory and
  prints names only.
- `run` passes the bundle to the child process and removes envsnap's own `ONECLAW_AGENT_API_KEY` from the child's
  environment. The exit code passes through.
- A malformed line is reported by line number only, never echoed, since it may hold a value.
- `rollback` never deletes: it writes the old content as a new version marked `restored_from`, which `log` shows.

## Setup

Node 22.18+ (runs the TypeScript directly).

```bash
npm install
npm link                 # puts `envsnap` on your PATH
cp .env.example .env     # envsnap reads this .env from its own folder, so it works from any project
```

Create the agent and its single policy (with a human key or `1claw login`):

```bash
1claw agent create envsnap --token-ttl 300 --vault-ids <vault-id>
1claw policy create --vault <vault-id> --principal-type agent --principal-id <agent-id> \
  --path 'envsnap/**' --permissions read,write
1claw policy list --vault <vault-id>   # `agent create` may add an extra examples/** policy: delete it
```

Put the agent key and vault ID in `.env`. Then, in any project:

```bash
cd ~/code/acme-shop
envsnap push
envsnap run -- npm start
```

## Tests

```bash
npm test        # in-memory fake of the 1Claw versions API, no network
npm run smoke   # one live run (ONECLAW_SMOKE=1): about 6 calls, project "smoke-test"
npm run build   # tsc --noEmit
```

The tests check that values never appear in `push`, `log`, `diff` or `rollback` output, that `log` makes exactly one
metadata call, that `run` hides the vault key from the child, that bad input is rejected before any API call, and
that a 402 stops the run.

To re-record the demo: `vhs docs/demo.tape` (needs [VHS](https://github.com/charmbracelet/vhs)). 1Claw keeps version
numbers after a delete, so use a project name you have not pushed before.

## License

MIT
