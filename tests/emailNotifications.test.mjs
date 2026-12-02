import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

for (const script of ['pullSales', 'sendEmails']) {
    for (const scenario of ['empty', 'paused', 'positive', 'failure']) {
        test(`${script}: ${scenario} runs send only appropriate Discord alerts`, () => {
            const result = spawnSync(process.execPath, [
                '--import', 'tsx', '--experimental-test-module-mocks',
                fileURLToPath(new URL('./fixtures/emailNotifications.mjs', import.meta.url)),
                script, scenario,
            ], { encoding: 'utf8', timeout: 15000 });
            assert.equal(result.status, scenario === 'failure' ? 1 : 0, result.stderr);
            const output = result.stdout.split('\n').find(line => line.startsWith('RESULT:'));
            assert.ok(output, result.stdout);
            const { payloads, deliveries, queueReads } = JSON.parse(output.slice('RESULT:'.length));
            assert.equal(deliveries, script === 'sendEmails' && scenario === 'positive' ? 1 : 0);
            assert.equal(queueReads, scenario === 'paused' ? 0 : 1);
            if (scenario === 'empty' || scenario === 'paused') {
                assert.deepEqual(payloads, []);
            } else {
                assert.equal(payloads.length, 1);
                assert.equal(payloads[0].embeds[0].title, `${scenario === 'failure' ? 'ERROR' : 'OK'}: ${script}`);
                assert.equal(payloads[0].content, scenario === 'failure' ? '<@&123>' : undefined);
                if (scenario === 'positive') {
                    assert.match(payloads[0].embeds[0].description,
                        script === 'pullSales' ? /Queued 2 new wishlist email items/ : /Processed 1 user emails containing 2 items/);
                }
            }
        });
    }
}
