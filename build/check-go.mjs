// Builds every Go code block in the lessons with the go command, and records what really happens:
//   - a normal block must build, be gofmt-formatted, and pass go vet and staticcheck;
//   - a block marked `broken` must fail to build, and the compiler's message must contain `expect`
//     (e.g. 'declared and not used');
//   - a block with `run` is executed, and its real output is recorded.
// The recorded compiler errors and program output go to content/generated/outputs.json, and the
// site shows exactly that text. The build refuses to run if a block has no recorded result.
//
//   node build/check-go.mjs          # only blocks that changed since the last run
//   node build/check-go.mjs --all    # every block again
//
// Block fields used here:
//   code, path ('main.go' by default), broken + expect, module (module name, 'hello' by default),
//   deps (['github.com/jackc/pgx/v5 v5.7.6', …]: required modules; go mod tidy fills go.sum),
//   files (other files of the same module: { 'parse.go': '...' }), fragment (not built: a piece of a file),
//   lint: ['SA4006', …] for a block that knowingly upsets go vet or staticcheck (the lesson shows it),
//   run: true | { args, stdin, files, env, exit, binary, goFlags }:
//     goFlags: flags for go run itself, like ['-race'];
//     go run . with the args; `binary: true` builds with go build first and runs ./<module>, so the
//     real exit code shows (go run reports a non-zero exit as "exit status N" and exits 1 itself);
//   test: true | { args, exit, env }: go test with the args (and environment), and its report is recorded;
//   db: SQL run against the local Postgres before the block is built and run, to reset its tables;
//   run.serve: { port, requests: [[curl args…] or { wait: ms }, …] } for a server: the binary is started,
//     each request is sent with curl, the responses are recorded (without the Date header, which changes
//     every second), and the server is stopped with Ctrl-C (SIGINT); its log is recorded too.
// Week 6 (Laravel Go): `app: true` for a file of a Laravel Go application. The block is built inside a copy
// of the starter app in build/fixtures/laravel-app (with build/fixtures/laravel-app.env as its .env), with
// `files` and the block's own code written over it, and `remove: [paths]` deleted from it. Its run is:
//   run: { setup: [[args]…] (./app commands run first, not shown), commands: [[args]…] (recorded),
//          serve: { port, requests, alongside: [[args]…] (./app commands started next to the server,
//          such as ['queue:work'], stopped with Ctrl-C after the requests; their logs are recorded) },
//          after: [[args]…] (recorded, once the server has stopped), env }
// The app's database (`laravel`, from its .env) is dropped and created again before each run.
// PHP blocks marked `lint: true` are checked with php -l (they are never run: no Laravel here).
//
// From Week 4 on, programs also need:
//   - Postgres at $CHECK_DATABASE_URL (default postgres://postgres@127.0.0.1:5432/nordic);
//   - the fixture API (build/fixtures/api.mjs), which this script starts on 127.0.0.1:8000 by itself.

import { readdirSync, writeFileSync, readFileSync, mkdirSync, rmSync, existsSync, openSync, closeSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { connect } from 'node:net';
import { tmpdir, homedir } from 'node:os';
import { spawnSync, spawn, fork } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { goBlocks, blockKey, filePathOf, codeBlocks, moduleBase } from './blocks.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'content', 'generated', 'outputs.json');
const ALL = process.argv.includes('--all');
// One folder per module name, so a panic's stack trace shows a short path: /tmp/go-playbook/hello/main.go.
const WORK = join(tmpdir(), 'go-playbook');
const GO_VERSION = 'go1.27.4';                              // the release the whole site is checked on
const DATABASE_URL = process.env.CHECK_DATABASE_URL || 'postgres://postgres@127.0.0.1:5432/nordic';
mkdirSync(WORK, { recursive: true });

// The environment a reader has: no GOFLAGS or GODEBUG left over from this machine, and this exact Go.
const { GOFLAGS, GODEBUG, GOEXPERIMENT, ...env } = process.env;
env.GOTOOLCHAIN = 'local';
env.NO_COLOR = '1';
// Where an outbound proxy is in use but lists Go's module servers as "no proxy" (as some sandboxes do),
// they are reached through the proxy instead.
for (const k of ['NO_PROXY', 'no_proxy']) if (env[k]) env[k] = env[k].split(',').filter(h => !/golang\.org$/.test(h)).join(',');
const STATICCHECK = join(env.GOPATH || join(homedir(), 'go'), 'bin', 'staticcheck');
{
  const v = spawnSync('go', ['env', 'GOVERSION'], { encoding: 'utf8', env });
  if (v.stdout.trim() !== GO_VERSION) { console.error(`This site is checked on ${GO_VERSION}; \`go\` here is ${v.stdout.trim() || 'missing'}.`); process.exit(1); }
  if (!existsSync(STATICCHECK)) { console.error(`staticcheck is missing: go install honnef.co/go/tools/cmd/staticcheck@latest`); process.exit(1); }
}

const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};

// The stand-in Laravel API, for programs that make HTTP calls. Stopped when this script ends.
const api = fork(join(ROOT, 'build', 'fixtures', 'api.mjs'), [], { stdio: 'ignore' });
await new Promise((resolve, reject) => { api.once('message', resolve); api.once('exit', code => reject(new Error(`fixture API exited (${code}): is port 8000 free?`))); });
process.on('exit', () => api.kill());

const resetDb = sql => spawnSync('psql', [DATABASE_URL, '-q', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', env: { ...process.env, PGOPTIONS: '--client-min-messages=warning' } });
const results = {};
let checked = 0, reused = 0;
const failures = [];

const files = readdirSync(join(ROOT, 'content', 'lessons')).filter(f => f.endsWith('.mjs')).sort();

const go = (args, cwd, input, extra = {}) => {
  const vars = { ...env, DATABASE_URL };
  for (const [k, v] of Object.entries(extra)) { if (v === null) delete vars[k]; else vars[k] = v; }
  return spawnSync('go', args, { cwd, input, encoding: 'utf8', env: vars, timeout: 600_000 });
};
const clean = text => text.replace(/\x1b\[[0-9;]*m/g, '').split('\n')
  .filter(l => !/^go: (downloading|finding|added|upgraded|found) /.test(l))
  .join('\n').replace(/\s+$/, '');

for (const file of files) {
  const lesson = (await import(pathToFileURL(join(ROOT, 'content', 'lessons', file)).href)).default;
  for (const b of goBlocks(lesson)) {
    const key = blockKey(b);
    const where = `${file}: ${b.path || 'main.go'}`;
    if (!ALL && previous[key]) { results[key] = previous[key]; reused++; continue; }

    if (b.app) { await checkApp(b, key, where); continue; }

    const modulePath = b.module || 'hello';
    const name = moduleBase(b);
    const dir = join(WORK, name);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    // go.mod exactly as `go mod init` writes it, then the required modules.
    const init = go(['mod', 'init', modulePath], dir);
    if (init.status !== 0) { failures.push(`${where}: go mod init failed:\n${init.stderr}`); continue; }
    const sources = { ...(b.files || {}), [filePathOf(b)]: b.code };
    for (const [p, src] of Object.entries(sources)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), src.replace(/\n?$/, '\n')); }
    if (b.deps?.length) {
      const get = go(['get', ...b.deps.map(d => d.replace(' ', '@'))], dir);
      if (get.status !== 0) { failures.push(`${where}: go get failed:\n${get.stderr}`); continue; }
      const tidy = go(['mod', 'tidy'], dir);
      if (tidy.status !== 0 && !b.broken) { failures.push(`${where}: go mod tidy failed:\n${tidy.stderr}`); continue; }
    }
    if (b.db) {
      const reset = resetDb(b.db);
      if (reset.status !== 0) { failures.push(`${where}: cannot reset the database at ${DATABASE_URL} (is Postgres running?):\n${reset.stderr}`); continue; }
    }

    const build = go(['build', '-o', name, '.'], dir);
    checked++;
    const stderr = clean(build.stderr);
    if (b.broken) {
      if (build.status === 0) { failures.push(`${where}: marked broken, but it builds`); continue; }
      if (b.expect && !stderr.includes(b.expect)) { failures.push(`${where}: expected "${b.expect}", got:\n${stderr}`); continue; }
      results[key] = { compiler: stderr };
      continue;
    }
    if (build.status !== 0) { failures.push(`${where}: does not build:\n${stderr}`); continue; }

    // The code on the site is exactly gofmt's output, and go vet and staticcheck accept it. A block may
    // name the checks it knowingly upsets (`lint: ['SA4006']`); the lesson then shows and explains them.
    const unformatted = Object.keys(sources).filter(p => p.endsWith('.go')).filter(p => spawnSync('gofmt', ['-l', p], { cwd: dir, encoding: 'utf8' }).stdout.trim());
    if (unformatted.length) { failures.push(`${where}: not formatted like gofmt: ${unformatted.join(', ')} (run node build/fmt-go.mjs)`); continue; }
    const vet = go(['vet', './...'], dir);
    const sc = spawnSync(STATICCHECK, ['./...'], { cwd: dir, encoding: 'utf8', env });
    const lintText = clean(vet.stderr + sc.stdout + sc.stderr).replace(/^# \S+\n?/gm, '').trim();
    if (lintText && !b.lint) { failures.push(`${where}: go vet / staticcheck:\n${lintText}`); continue; }
    if (b.lint && !lintText) { failures.push(`${where}: expects go vet or staticcheck to complain, but they are happy`); continue; }
    if (b.lint && b.lint.some(code => !lintText.includes(code))) { failures.push(`${where}: expected ${b.lint.join(', ')}, got:\n${lintText}`); continue; }

    const result = {};
    if (b.lint) result.lint = { vet: clean(vet.stderr), staticcheck: clean(sc.stdout + sc.stderr) };
    if (b.run && !b.run.serve) {
      const run = b.run === true ? {} : b.run;
      for (const [p, content] of Object.entries(run.files || {})) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), content); }
      // stdout and stderr go to the same file, so the page shows them in the order a terminal does.
      const outFile = join(WORK, 'output.txt');
      const fd = openSync(outFile, 'w');
      const vars = { ...env, DATABASE_URL };
      for (const [k, v] of Object.entries(run.env || {})) { if (v === null) delete vars[k]; else vars[k] = v; }
      const [cmd, args] = run.binary ? [join(dir, name), run.args || []] : ['go', ['run', ...(run.goFlags || []), '.', ...(run.args || [])]];
      const exec = spawnSync(cmd, args, { cwd: dir, input: run.stdin ?? '', stdio: ['pipe', fd, fd], env: vars, timeout: 600_000 });
      closeSync(fd);
      const output = clean(readFileSync(outFile, 'utf8'));
      const exit = exec.status;
      if ((run.exit ?? 0) !== exit) { failures.push(`${where}: exited with ${exit}, expected ${run.exit ?? 0}:\n${output}`); continue; }
      result.output = output;
      result.exit = exit;
    }
    if (b.run && b.run.serve) {
      const run = b.run;
      const vars = { ...env, DATABASE_URL };
      for (const [k, v] of Object.entries(run.env || {})) { if (v === null) delete vars[k]; else vars[k] = v; }
      for (const [p, content] of Object.entries(run.files || {})) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), content); }
      // The built binary itself, not `go run`: Ctrl-C must reach the server, not the go command.
      const server = spawn(join(dir, name), run.args || [], { cwd: dir, env: vars, stdio: ['ignore', 'pipe', 'pipe'] });
      let log = '';
      server.stdout.on('data', d => { log += d; });
      server.stderr.on('data', d => { log += d; });
      const exited = new Promise(resolve => server.on('exit', resolve));
      let up = false;
      for (let i = 0; i < 100 && !up; i++) {
        // A bare TCP connection, not an HTTP request, so the probe leaves no line in the server's log.
        up = await new Promise(resolve => {
          const socket = connect(run.serve.port, '127.0.0.1', () => { socket.destroy(); resolve(true); });
          socket.on('error', () => resolve(false));
        });
        if (!up) await new Promise(r => setTimeout(r, 200));
      }
      if (!up) { server.kill('SIGKILL'); failures.push(`${where}: the server did not start on port ${run.serve.port}:\n${log}`); continue; }
      const responses = [];
      for (const args of run.serve.requests) {
        if (!Array.isArray(args) && args.wait) { await new Promise(r => setTimeout(r, args.wait)); responses.push({ wait: args.wait }); continue; }
        const out = spawnSync('curl', args, { cwd: dir, encoding: 'utf8', timeout: 30_000 });   // in the module's folder: -d @file.json reads run.files
        const text = (out.stdout + out.stderr).replace(/\r/g, '').split('\n').filter(l => !/^date: /i.test(l)).join('\n').replace(/\s+$/, '');
        responses.push({ args, out: text });
      }
      server.kill('SIGINT');
      const code = await Promise.race([exited, new Promise(r => setTimeout(() => r('timeout'), 25_000))]);
      if (code === 'timeout') { server.kill('SIGKILL'); failures.push(`${where}: the server did not stop within 25 s of Ctrl-C`); continue; }
      // serve.exit: the exit code the server must stop with after Ctrl-C (a graceful shutdown says 0).
      if (run.serve.exit !== undefined && code !== run.serve.exit) { failures.push(`${where}: the server exited with ${code} after Ctrl-C, expected ${run.serve.exit}:\n${log}`); continue; }
      result.serve = responses;
      const serverLog = clean(log);
      if (serverLog) result.log = serverLog;
    }
    if (b.test) {
      const t = b.test === true ? {} : b.test;
      // -count=1: never "(cached)", so the report is the same on every run.
      const exec = go(['test', '-count=1', ...(t.args || [])], dir, undefined, t.env || {});
      if ((t.exit ?? 0) !== exec.status) { failures.push(`${where}: go test exited with ${exec.status}, expected ${t.exit ?? 0}:\n${exec.stdout}${exec.stderr}`); continue; }
      // Timings change on every run; the page shows them as they were, so nothing is hidden, but the
      // key stays stable because it depends on the code, not on the output.
      result.test = clean(exec.stdout + exec.stderr);
      result.exit = exec.status;
    }
    results[key] = result;
  }
}

// A Laravel Go application: the starter, with the lesson's files written over it.
async function checkApp(b, key, where) {
  const dir = join(WORK, 'app');
  rmSync(dir, { recursive: true, force: true });
  cpSync(join(ROOT, 'build', 'fixtures', 'laravel-app'), dir, { recursive: true });
  rmSync(join(dir, 'SOURCE.md'));
  cpSync(join(ROOT, 'build', 'fixtures', 'laravel-app.env'), join(dir, '.env'));
  for (const p of b.remove || []) rmSync(join(dir, p), { recursive: true, force: true });
  const sources = { ...(b.files || {}), [filePathOf(b)]: b.code };
  for (const [p, src] of Object.entries(sources)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), src.replace(/\n?$/, '\n')); }
  // The app reads DATABASE_URL from its .env, as a reader's app does.
  const vars = { ...env };
  delete vars.DATABASE_URL;
  const run = b.run === true ? {} : (b.run || {});
  for (const [k, v] of Object.entries(run.env || {})) { if (v === null) delete vars[k]; else vars[k] = v; }
  const goApp = args => spawnSync('go', args, { cwd: dir, encoding: 'utf8', env: vars, timeout: 600_000 });

  const build = goApp(['build', '-o', 'app', '.']);
  checked++;
  const stderr = clean(build.stderr);
  if (b.broken) {
    if (build.status === 0) { failures.push(`${where}: marked broken, but it builds`); return; }
    if (b.expect && !stderr.includes(b.expect)) { failures.push(`${where}: expected "${b.expect}", got:\n${stderr}`); return; }
    results[key] = { compiler: stderr };
    return;
  }
  if (build.status !== 0) { failures.push(`${where}: does not build:\n${stderr}`); return; }
  const unformatted = Object.keys(sources).filter(p => p.endsWith('.go')).filter(p => spawnSync('gofmt', ['-l', p], { cwd: dir, encoding: 'utf8' }).stdout.trim());
  if (unformatted.length) { failures.push(`${where}: not formatted like gofmt: ${unformatted.join(', ')} (run node build/fmt-go.mjs)`); return; }
  const vet = goApp(['vet', './...']);
  const sc = spawnSync(STATICCHECK, ['./...'], { cwd: dir, encoding: 'utf8', env: vars });
  const lintText = clean(vet.stderr + sc.stdout + sc.stderr).replace(/^# \S+\n?/gm, '').trim();
  if (lintText && !b.lint) { failures.push(`${where}: go vet / staticcheck:\n${lintText}`); return; }
  if (b.lint && !lintText) { failures.push(`${where}: expects go vet or staticcheck to complain, but they are happy`); return; }
  const result = {};
  if (b.lint) result.lint = { vet: clean(vet.stderr), staticcheck: clean(sc.stdout + sc.stderr) };

  if (b.run) {
    const resetApp = () => spawnSync('psql', ['postgres://postgres@127.0.0.1:5432/postgres', '-q', '-v', 'ON_ERROR_STOP=1'], {
      input: 'DROP DATABASE IF EXISTS laravel WITH (FORCE);\nCREATE DATABASE laravel;\n', encoding: 'utf8', env: { ...process.env, PGOPTIONS: '--client-min-messages=warning' },
    });
    let reset = resetApp();
    // A sandbox may stop Postgres while it sits idle: start it once and try again.
    if (reset.status !== 0 && /Connection refused/.test(reset.stderr)) {
      spawnSync('service', ['postgresql', 'start'], { encoding: 'utf8' });
      await new Promise(r => setTimeout(r, 2000));
      reset = resetApp();
    }
    if (reset.status !== 0) { failures.push(`${where}: cannot reset the app's database (is Postgres running?):\n${reset.stderr}`); return; }
    // run.databases: { nordic: SQL }: other local databases the app reads, set up before the run.
    for (const [name, sql] of Object.entries(run.databases || {})) {
      const setup = spawnSync('psql', [`postgres://postgres@127.0.0.1:5432/${name}`, '-q', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', env: { ...process.env, PGOPTIONS: '--client-min-messages=warning' } });
      if (setup.status !== 0) { failures.push(`${where}: setting up the ${name} database failed:\n${setup.stderr}`); return; }
    }
    if (b.db) {
      const extra = spawnSync('psql', ['postgres://postgres@127.0.0.1:5432/laravel', '-q', '-v', 'ON_ERROR_STOP=1'], { input: b.db, encoding: 'utf8', env: { ...process.env, PGOPTIONS: '--client-min-messages=warning' } });
      if (extra.status !== 0) { failures.push(`${where}: db SQL failed:\n${extra.stderr}`); return; }
    }
    // One ./app command, stdout and stderr in one file, in the order a terminal shows them.
    // {{latest-workflow-run}} in a command's arguments is the ID of the newest workflow run, which is a
    // new UUID on every check; the page shows the real ID that was passed.
    const latestRun = () => spawnSync('psql', ['postgres://postgres@127.0.0.1:5432/laravel', '-tA', '-c', 'select id from workflow_runs order by created_at desc, id desc limit 1'], { encoding: 'utf8' }).stdout.trim();
    const command = (args, expectExit) => {
      if ((args.args || args).includes('{{latest-workflow-run}}')) {
        const id = latestRun();
        if (!id) throw new Error('{{latest-workflow-run}}: there is no workflow run');
        if (args.args) args = { ...args, args: args.args.map(a => a === '{{latest-workflow-run}}' ? id : a) };
        else args = args.map(a => a === '{{latest-workflow-run}}' ? id : a);
      }
      const outFile = join(WORK, 'output.txt');
      const fd = openSync(outFile, 'w');
      const exec = spawnSync(join(dir, 'app'), args.args || args, { cwd: dir, input: args.stdin ?? '', stdio: ['pipe', fd, fd], env: vars, timeout: 600_000 });
      closeSync(fd);
      const out = clean(readFileSync(outFile, 'utf8'));
      const want = args.exit ?? expectExit ?? 0;
      if (exec.status !== want) throw new Error(`./app ${(args.args || args).join(' ')} exited with ${exec.status}, expected ${want}:\n${out}`);
      return { args: args.args || args, out, exit: exec.status };
    };
    try {
      for (const args of run.setup || []) command(args);
      if (run.commands) result.commands = run.commands.map(a => command(a));
    } catch (e) { failures.push(`${where}: ${e.message}`); return; }

    if (run.serve) {
      const started = [];
      const startApp = args => {
        const p = spawn(join(dir, 'app'), args, { cwd: dir, env: vars, stdio: ['ignore', 'pipe', 'pipe'] });
        const rec = { args, log: '', exited: null };
        p.stdout.on('data', d => { rec.log += d; });
        p.stderr.on('data', d => { rec.log += d; });
        rec.exited = new Promise(resolve => p.on('exit', resolve));
        rec.proc = p;
        started.push(rec);
        return rec;
      };
      const waitUp = async () => {
        for (let i = 0; i < 100; i++) {
          const up = await new Promise(resolve => {
            const socket = connect(run.serve.port, '127.0.0.1', () => { socket.destroy(); resolve(true); });
            socket.on('error', () => resolve(false));
          });
          if (up) return true;
          await new Promise(r => setTimeout(r, 200));
        }
        return false;
      };
      // Ctrl-C to each process, workers first; '' when they all stopped with 0, else the problem.
      const stopAll = async list => {
        for (const rec of list) {
          rec.proc.kill('SIGINT');
          const code = await Promise.race([rec.exited, new Promise(r => setTimeout(() => r('timeout'), 25_000))]);
          if (code === 'timeout') { started.forEach(s => s.proc.kill('SIGKILL')); return `./app ${rec.args.join(' ')} did not stop within 25 s of Ctrl-C`; }
          if (code !== 0) return `./app ${rec.args.join(' ')} exited with ${code} after Ctrl-C:\n${rec.log}`;
        }
        return '';
      };
      let server = startApp([]);
      if (!await waitUp()) { started.forEach(s => s.proc.kill('SIGKILL')); failures.push(`${where}: the app did not start on port ${run.serve.port}:\n${server.log}`); return; }
      let others = (run.serve.alongside || []).map(startApp);
      if (others.length) await new Promise(r => setTimeout(r, 1000));
      const responses = [];
      for (const args of run.serve.requests || []) {
        if (!Array.isArray(args) && args.wait) { await new Promise(r => setTimeout(r, args.wait)); responses.push({ wait: args.wait }); continue; }
        // { restart: true }: every process stops with Ctrl-C and starts again, as in a deploy.
        if (!Array.isArray(args) && args.restart) {
          const problem = await stopAll([...others, server]);
          if (problem) { failures.push(`${where}: ${problem}`); return; }
          responses.push({ restart: [...others, server].map(o => ({ args: o.args, log: clean(o.log) })) });
          server = startApp([]);
          if (!await waitUp()) { started.forEach(s => s.proc.kill('SIGKILL')); failures.push(`${where}: the app did not start again:\n${server.log}`); return; }
          others = (run.serve.alongside || []).map(startApp);
          if (others.length) await new Promise(r => setTimeout(r, 1000));
          continue;
        }
        const out = spawnSync('curl', args, { cwd: dir, encoding: 'utf8', timeout: 30_000 });
        const text = (out.stdout + out.stderr).replace(/\r/g, '').split('\n').filter(l => !/^date: /i.test(l)).join('\n').replace(/\s+$/, '');
        responses.push({ args, out: text });
      }
      // The workers stop first, then the server, each with Ctrl-C.
      const problem = await stopAll([...others, server]);
      if (problem) { failures.push(`${where}: ${problem}`); return; }
      result.serve = responses;
      const serverLog = clean(server.log);
      if (serverLog) result.log = serverLog;
      if (others.length) result.alongside = others.map(o => ({ args: o.args, log: clean(o.log) }));
    }
    try {
      if (run.after) result.after = run.after.map(a => command(a));
    } catch (e) { failures.push(`${where}: ${e.message}`); return; }
  }
  if (b.test) {
    const t = b.test === true ? {} : b.test;
    const tvars = { ...vars, ...(t.env || {}) };
    const exec = spawnSync('go', ['test', '-count=1', ...(t.args || ['./...'])], { cwd: dir, encoding: 'utf8', env: tvars, timeout: 600_000 });
    if ((t.exit ?? 0) !== exec.status) { failures.push(`${where}: go test exited with ${exec.status}, expected ${t.exit ?? 0}:\n${exec.stdout}${exec.stderr}`); return; }
    result.test = clean(exec.stdout + exec.stderr);
    result.exit = exec.status;
  }
  results[key] = result;
}

// PHP that calls the Go tools: syntax-checked, never executed (there is no Laravel app here).
for (const file of files) {
  const lesson = (await import(pathToFileURL(join(ROOT, 'content', 'lessons', file)).href)).default;
  for (const b of codeBlocks(lesson)) {
    if (b.lang !== 'php' || !b.lint) continue;
    const path = join(WORK, 'lint.php');
    writeFileSync(path, b.code);
    const lint = spawnSync('php', ['-l', path], { encoding: 'utf8' });
    if (lint.status !== 0) failures.push(`${file}: ${b.path}: php -l failed:\n${lint.stdout}${lint.stderr}`);
  }
}

if (failures.length) {
  console.error(`\n${failures.length} problem${failures.length > 1 ? 's' : ''}:\n\n${failures.join('\n\n')}`);
  process.exit(1);
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(results, null, 2) + '\n');
console.log(`Go blocks: ${checked} built, ${reused} unchanged. Results in content/generated/outputs.json.`);
process.exit(0);
