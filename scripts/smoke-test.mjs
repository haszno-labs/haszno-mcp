#!/usr/bin/env node
/**
 * Smoke test for the @haszno/mcp npm archive.
 * Usage: node scripts/smoke-test.mjs <archive.tgz>
 *
 * Installs the archive into a fresh temporary directory (no API keys, no
 * config file, empty HOME), then checks:
 *   1. The server answers initialize and tools/list over stdio with a
 *      non-empty tool list and the right version.
 *   2. import('@haszno/mcp/lib') resolves and exports createClient.
 */
import { spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const TIMEOUT_MS = 60_000;

const archivePath = process.argv[2];
if (!archivePath) {
  console.error('Usage: node scripts/smoke-test.mjs <archive.tgz>');
  process.exit(1);
}
const absArchivePath = resolve(archivePath);

const tmpDir = mkdtempSync(join(tmpdir(), 'haszno-mcp-smoke-'));
let cleanedUp = false;

function cleanup() {
  if (cleanedUp) return;
  cleanedUp = true;
  try { rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(130));

function fail(msg) {
  console.error(`\nSMOKE TEST FAILED: ${msg}`);
  process.exit(1);
}

/** Env stripped of API keys and tokens; fresh HOME so no config is read. */
function smokeEnv() {
  const env = { ...process.env, HOME: tmpDir };
  for (const k of [
    'HASZNO_API_KEY', 'HASZNO_API_TOKEN', 'ARFUTAR_API_KEY',
    'HASZNO_API_URL', 'ARFUTAR_API_URL',
    // actions/setup-node writes an .npmrc for publishing; this install must not depend on it.
    'NODE_AUTH_TOKEN', 'NPM_CONFIG_USERCONFIG',
  ]) delete env[k];
  return env;
}

async function main() {
  // ── Install ──────────────────────────────────────────────────────────────
  const install = spawnSync(
    'npm', ['install', '--prefix', tmpDir, '--ignore-scripts', absArchivePath],
    { cwd: tmpDir, env: smokeEnv(), timeout: 3 * TIMEOUT_MS, encoding: 'utf8' },
  );
  if (install.status !== 0) fail(`npm install failed: ${install.error?.message ?? `exit ${install.status}`}\n${install.stderr ?? ''}`);

  const pkgJson = JSON.parse(
    readFileSync(
      join(tmpDir, 'node_modules', '@haszno', 'mcp', 'package.json'),
      'utf8',
    ),
  );
  const expectedVersion = pkgJson.version;
  // Start it the way users do, so a wrong "bin" entry or a missing shebang fails here too.
  const bin = join(tmpDir, 'node_modules', '.bin', 'haszno-mcp');

  // ── 1. MCP server: initialize → notifications/initialized → tools/list ──
  const { serverVersion, toolCount } = await new Promise((resolveP, rejectP) => {
    const child = spawn(bin, [], {
      cwd: tmpDir,
      env: smokeEnv(),
    });

    let lineBuffer = '';
    let stderr = '';
    let done = false;
    let gotInit = false;
    let serverVersion = '';

    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      child.kill('SIGKILL');
      rejectP(new Error(
        `MCP server timed out after ${TIMEOUT_MS / 1000}s\nstderr: ${stderr}`,
      ));
    }, TIMEOUT_MS);

    function handleLine(line) {
      if (!line) return;
      let msg;
      try { msg = JSON.parse(line); } catch {
        child.kill('SIGKILL');
        fail(`the server wrote something other than JSON to stdout: ${line}`);
      }

      if (!gotInit && msg?.id === 1) {
        if (msg.error) {
          clearTimeout(timer);
          child.kill('SIGKILL');
          if (!done) { done = true; rejectP(new Error(`initialize error: ${JSON.stringify(msg.error)}`)); }
          return;
        }
        gotInit = true;
        serverVersion = msg.result?.serverInfo?.version ?? '';
        // Acknowledge then request the tool list.
        child.stdin.write(
          JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n',
        );
        child.stdin.write(
          JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n',
        );
      } else if (gotInit && msg?.id === 2) {
        clearTimeout(timer);
        child.kill('SIGKILL');
        if (done) return;
        done = true;
        if (msg.error) {
          rejectP(new Error(`tools/list error: ${JSON.stringify(msg.error)}`));
        } else {
          resolveP({ serverVersion, toolCount: (msg.result?.tools ?? []).length });
        }
      }
    }

    child.stdout.on('data', (chunk) => {
      lineBuffer += chunk.toString('utf8');
      let idx;
      while ((idx = lineBuffer.indexOf('\n')) !== -1) {
        const line = lineBuffer.slice(0, idx).trimEnd();
        lineBuffer = lineBuffer.slice(idx + 1);
        handleLine(line);
      }
    });

    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    // A program that exits early breaks this pipe; the close handler reports the cause.
    child.stdin.on('error', () => {});

    child.on('error', (err) => {
      clearTimeout(timer);
      if (!done) { done = true; rejectP(new Error(`MCP server: ${err.message}`)); }
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (!done) {
        done = true;
        rejectP(new Error(
          `MCP server exited ${code ?? '?'} before answering\nstderr: ${stderr}`,
        ));
      }
    });

    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'smoke-test', version: '0.0.1' },
        },
      }) + '\n',
    );
  });

  if (serverVersion !== expectedVersion)
    fail(`MCP server version "${serverVersion}" does not match package.json version "${expectedVersion}"`);
  if (toolCount === 0)
    fail('MCP server tools/list returned 0 tools');
  console.log(`✓ MCP server: version=${serverVersion}, ${toolCount} tools`);

  // ── 2. import('@haszno/mcp/lib') ─────────────────────────────────────────
  // Write the import check as a file in tmpDir so Node.js resolves the bare
  // specifier against the node_modules installed there.
  const libCheck = join(tmpDir, 'check-lib.mjs');
  writeFileSync(
    libCheck,
    "import { createClient } from '@haszno/mcp/lib';\n"
    + "if (typeof createClient !== 'function') throw new Error('createClient not a function');\n"
    + "console.log('ok');\n",
  );
  const libResult = spawnSync(
    process.execPath, [libCheck],
    { cwd: tmpDir, env: smokeEnv(), timeout: TIMEOUT_MS, encoding: 'utf8' },
  );
  if (libResult.status !== 0 || !libResult.stdout.trim().includes('ok'))
    fail(`import('@haszno/mcp/lib') failed:\n${libResult.stderr || libResult.stdout}`);
  console.log("✓ import('@haszno/mcp/lib'): createClient exported");

  console.log('\n✅ ALL SMOKE TESTS PASSED');
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
