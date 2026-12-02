import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(new URL('../scripts/reportBatch.mjs', import.meta.url));
const runReporter = (env, status) => new Promise(resolve => {
    const child = spawn(process.execPath, [script, status], { env: { ...process.env, ...env }, stdio: 'ignore' });
    child.on('exit', resolve);
});

test('upserts the direct runner status row with the service key', async t => {
    const requests = [];
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', c => { body += c; });
        req.on('end', () => { requests.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(body) }); res.writeHead(201).end(); });
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    t.after(() => server.close());
    const runId = '3f1c8f0e-2b7a-4c1d-9e5f-0a1b2c3d4e5f';
    const code = await runReporter({ SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_KEY: 'service-key', EMAIL_RUN_ID: runId }, 'ok');
    assert.equal(code, 0);
    const [r] = requests;
    assert.equal(r.method, 'POST');
    assert.equal(r.url, '/rest/v1/linux_email_status');
    assert.equal(r.headers.authorization, 'Bearer service-key');
    assert.match(r.headers.prefer, /resolution=merge-duplicates/);
    assert.deepEqual({ ...r.body, updated_at: undefined }, { runner_id: 'direct', run_id: runId, status: 'ok', updated_at: undefined });
});

test('rejects unknown statuses and non-success responses', async t => {
    const server = http.createServer((req, res) => { req.resume(); req.on('end', () => res.writeHead(401).end()); });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    t.after(() => server.close());
    const env = { SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_KEY: 'k', EMAIL_RUN_ID: '3f1c8f0e-2b7a-4c1d-9e5f-0a1b2c3d4e5f' };
    assert.notEqual(await runReporter(env, 'done'), 0);
    assert.notEqual(await runReporter(env, 'ok'), 0);
});
