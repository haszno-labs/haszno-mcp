# Publishing to npm: steps for the owner

The package is **already published** as [`@haszno/mcp`](https://www.npmjs.com/package/@haszno/mcp) (0.18.0, with provenance),
and `io.github.haszno-labs/haszno` 0.18.0 is listed in the official MCP Registry (checked 2026-12-30). The unscoped name
`haszno-mcp` answers 404 because it was never used: `haszno-mcp` is only the name of the command inside the package.
Keep the scoped name; renaming would break every existing install.

So there is nothing to publish by hand. A new version goes out when a merge to `main` carries a new version number
(`.github/workflows/release.yml`).

## Release the new README, keywords and smaller package

npm shows the README and keywords of the last published version. A merge without a version bump publishes nothing.

1. On the branch of the pull request, merge the latest `main`, then run:
   ```bash
   npm ci
   npm run bump          # skip it if the branch is already newer than main; new patch version in package.json, package-lock.json, server.json and dist/
   npm run typecheck && npm test
   npm pack --dry-run    # expect dist/*.js, dist/*.d.ts, the two READMEs, LICENSE, package.json
   ```
2. Commit the result, push, and wait for CI to pass.
3. Merge to `main`. **This publishes.** The `release` workflow packs, smoke-tests, publishes to npm, creates the GitHub
   release and lists the version in the MCP Registry. The `desktop bundle` workflow attaches the `.mcpb` file.

## One-time settings (only if the publish step fails)

The workflow reads the repository secret `NPM_TOKEN`. If npm rejects it (expired or revoked):

1. Sign in on npmjs.com with an account that may publish in the `@haszno` scope.
2. Access Tokens → Generate New Token → a granular token, read and write, limited to `@haszno/mcp`, usable from CI
   without a one-time password.
3. GitHub → the repository → Settings → Secrets and variables → Actions → update `NPM_TOKEN`.
4. Actions → the failed `release` run → Re-run failed jobs.

The MCP Registry step needs no secret (GitHub OIDC).

## Check after the release

```bash
npm view @haszno/mcp version keywords
curl -s 'https://registry.modelcontextprotocol.io/v0/servers?search=io.github.haszno-labs/haszno&version=latest'
npx -y @haszno/mcp     # starts and waits for an MCP client; stop with Ctrl+C
```

A published version cannot be overwritten. For a bad release, publish a fixed patch version.
