# Developing the Actual fork

Use `main` for the version we customize. Keep the upstream release history
intact. A push to the fork and a deployment are separate actions.

## Start a task

Run these checks from the repository root. They work even if a previous agent
left changes in the checkout.

```sh
git status --short --branch
git remote -v
git log -1 --oneline
node --version
yarn --version
```

Expect `origin` to point to your fork and `upstream` to point to
`actualbudget/actual`. Use `main` as the default branch and production source.
Keep `master` and `personal` as historical references. Preserve existing work. Use a separate Git worktree if
another task owns the checkout. Each worktree needs its own dependencies.

Use the Node release in [.nvmrc](../.nvmrc) and the Yarn version pinned in
[package.json](../package.json). With Node and Corepack available, run the
following once per checkout. Run all Yarn commands from the root.

```sh
corepack enable
yarn install --immutable
yarn prepare
```

If the immutable install fails, inspect the Node and Yarn versions and the
lockfile diff before changing dependencies. For a new feature, start from a
clean, up-to-date main branch. Substitute a short task name for the example.

```sh
git switch main
git fetch origin main
git merge --ff-only origin/main
git switch -c feature/holdings-report
```

If the fast-forward fails, inspect both histories. Never discard local commits
to make a branch match a remote.

## Run a private preview

The default [Vite configuration](../packages/desktop-client/vite.config.mts)
listens on all interfaces. On a remote machine, use two terminals at the
repository root. Keep both processes running during development.

**Terminal 1** builds the plugin worker and watches for changes.

```sh
yarn start:service-plugins
```

**Terminal 2** serves the browser app and watches the core worker.

```sh
BROWSER=none yarn workspace @actual-app/web run start --mode=browser --host 127.0.0.1 --port 3001 --strictPort
```

From your laptop, replace `my-server` with your SSH alias.

```sh
ssh -N -L 127.0.0.1:3001:127.0.0.1:3001 my-server
```

Open <http://127.0.0.1:3001> in a dedicated development browser profile.
Choose **Don't use a server**, then **View demo**. Make a sample edit and
reload. If the page is blank, check both terminals and the browser console.
Check that `crossOriginIsolated` is true in the console.

### Test synchronization only when needed

Reserve port 5006 for the installed service. Use a fresh directory for every
independent test. This command starts the sync server in a third terminal.

```sh
dev_data=$(mktemp -d) && (
  export ACTUAL_DATA_DIR="$dev_data"
  export ACTUAL_HOSTNAME=127.0.0.1 ACTUAL_PORT=5007 NODE_ENV=development
  yarn start:server-monitor
)
```

Forward port 5007 the same way as 3001. Open <http://127.0.0.1:5007> in
another temporary browser profile. The development server proxies the web
app from port 3001. Check `curl -fsS http://127.0.0.1:5007/health` for
`UP`. Use a throwaway password. Confirm that a second profile can see a
sample edit after syncing. Stop the processes with Ctrl+C. The temporary
directory remains available as `$dev_data` in that shell.

Do not use real budgets, bank tokens, or production sync IDs in previews,
tests, assistant prompts, screenshots, or CI. A local browser can retain
budget data after the server stops. Check both the profile and server URL.

## Work with an agent

Give the agent one observable result. Use this brief when the scope is unclear.

```text
Goal and example:
What must stay unchanged:
Allowed data and side effects:
How to demonstrate success:
Deliverable (local diff, commit, PR, or deployment):
```

For example, ask for a holdings report where three shares at $12.50 display
as $37.50. Use a synthetic budget. Verify that refreshing the report leaves
the ledger and net worth unchanged. Keep broker connections out of scope.

1. Read [AGENTS.md](../AGENTS.md) and any instructions under the affected path.
   For UI changes, read [PRODUCT.md](../PRODUCT.md) and [DESIGN.md](../DESIGN.md).
2. Trace an existing example from the UI to its data source. State the
   acceptance check and identify writes, network calls, and migration risks.
3. Reproduce a defect before fixing it. For a feature, exercise one complete
   user action before broadening the change. Keep unrelated cleanup separate.
4. Run the narrow checks below. Inspect the diff for generated files,
   credentials, private data, and unrelated edits. Respect the requested
   delivery scope. A request to investigate does not authorize data changes.
5. Hand off the branch, commit or changed paths, checks and outcomes, any
   skipped checks, and the next concrete action. Say whether anything is live.

### Choose where to work

| Change                        | Start here                                   | First check                                       |
| ----------------------------- | -------------------------------------------- | ------------------------------------------------- |
| Screens, navigation, reports  | [Web client](../packages/desktop-client/src) | `yarn workspace @actual-app/web run test`         |
| Budget math, queries, imports | [Core](../packages/loot-core/src)            | `yarn workspace @actual-app/core run test:node`   |
| Browser storage and workers   | [Core](../packages/loot-core/src)            | `yarn workspace @actual-app/core run test:web`    |
| Authentication and file sync  | [Sync server](../packages/sync-server/src)   | `yarn workspace @actual-app/sync-server run test` |
| Programmatic budget access    | [API](../packages/api)                       | `yarn workspace @actual-app/api run test`         |

Append a matching test filename to a Vitest command for a faster check.
For browser changes, start the private preview first. This example uses the
existing accounts spec. Replace it with the affected spec.

```sh
yarn playwright install chromium
E2E_START_URL=http://127.0.0.1:3001 E2E_WORKERS=1 yarn e2e accounts.test.ts
```

### Protect financial data

- Follow the existing amount representation and rounding helpers. Test zero,
  negative amounts, and fractional units. Keep share quantities separate
  from currency amounts.
- For imports, replay the same input twice and verify that balances and row
  counts stay stable. Exercise a retry after a partial failure.
- For investment values, distinguish transfers, market changes, and income.
  Check that the same asset does not contribute twice to net worth.
- Start agent integrations with read-only operations. For writes, preview
  the target budget, affected records, and expected balance change. Verify
  the result against the authorized change. Use the budget API for budget
  operations. Direct database edits can bypass synchronization.
- For schema changes, test a fresh budget and an upgraded synthetic budget.
  Reopen and sync both. Record whether the previous build can read the result.

## Review and integrate

Run the repository type check before committing. Check formatting and the
working tree as well as the staged diff. Run the full suite for changes that
span workspaces or affect financial calculations, storage, or sync.

```sh
yarn typecheck
yarn lint
git diff --check
git diff --cached --check
yarn test
```

Run large jobs sequentially on small machines. Record failures with the
exact command and a short, sanitized error. A terminated job is inconclusive.
For user-visible changes, follow the [release note guidance](../packages/docs/docs/contributing/index.md).
Use the [agent PR rules](../.github/agents/pr-and-commit-rules.md). Target
`main` on the fork for fork-specific changes. The fork is public,
so keep private details out of commit messages, issues, and PRs.

### Bring in an upstream release

Start with a clean `main` branch. Review the upstream release notes,
migration changes, tool versions, and dependency changes. Use an integration
branch so a conflict cannot interrupt the running service. Replace the
example tag with the reviewed release.

```sh
git fetch upstream --tags
tag=v26.12.0
git log --oneline "main..$tag"
git diff --stat "$tag...main"
git switch -c "update/$tag" main
git merge --no-ff "$tag"
yarn install --immutable
```

Resolve conflicts against the intended behavior of the fork. Review the translation pin in `infra/translations.rev`. Run the review
checks and test the release on disposable data before merging into `main`.
Record the upstream tag and the resulting fork commit together.

## Operate a release

Follow [the release runbook](OPERATIONS.md). Keep hostnames, live configuration,
backups, and credentials outside the repository.

1. **Build** from a known revision with `scripts/ops/build`. It builds the
   browser and sync server with pinned translations. Record the translation
   revision too. Keep the running release separate from the checkout.
2. **Back up** before replacing a live release. Sync clients first. Export
   any local-only budgets. Stop writes and take a consistent copy of the
   entire server data directory, including server files and user files.
   Preserve configuration and recovery keys separately. Test recovery in
   isolation before a migration. Never attach backups to a PR.
3. **Verify** the candidate against disposable data. Check `/health`,
   `/info`, browser startup, sign-in, a sample edit, synchronization, and
   survival across a restart. Confirm the listener is private.
4. **Deploy** only within the requested scope. Keep the previous release.
   Check the live version, health, listener, and browser sign-in screen.
   Avoid synthetic writes to real budgets.
5. **Recover** if a check fails. Stop new writes and preserve the failed
   state. Switch back only if the old release supports the current data.
   Otherwise restore the matching backup into an isolated directory,
   reconcile newer changes, and verify it before switching traffic.

A healthy HTTP endpoint proves the process is responding. It does not
establish that a budget can be decrypted, opened, or synced.
