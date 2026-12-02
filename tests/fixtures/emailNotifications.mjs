import assert from 'node:assert/strict';
import { mock } from 'node:test';

const [script, scenario] = process.argv.slice(2);
process.env.PAUSE_ALL_EMAILS = scenario === 'paused' ? 'true' : 'false';
process.env.DISCORD_WEBHOOK_URL = 'https://discord.invalid/test';
process.env.DISCORD_MENTION_ROLE_ID = '123';
const payloads = [];
let deliveries = 0;
let queueReads = 0;
globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://discord.invalid/test');
    payloads.push(JSON.parse(options.body));
    return new Response(null, { status: 204 });
};
mock.module('../../lib/mythicPolicy.ts', {namedExports:{mythicEmailsAllowed:async()=>true,deliverableEmailItems:items=>items}});
mock.module('../../lib/supabase.ts', { namedExports: { supabase: {
    rpc: async () => {
        queueReads++;
        return { data: scenario === 'positive' ? 2 : 0,
            error: scenario === 'failure' ? new Error('Database unavailable') : null };
    },
} } });
mock.module('../../lib/emailQueue.ts', { namedExports: {
    getPendingEmailLogs: async () => scenario === 'positive' ? [{ UserID: 'test' }, { UserID: 'test' }] : [],
    groupEmailLogsByUser: logs => logs.length ? { test: logs } : {},
} });
mock.module('../../lib/deliveryJournal.ts', { namedExports: {
    createDeliveryJournal: () => ({ assertClear() {} }),
} });
mock.module('../../lib/emailClaims.ts', { namedExports: {
    assertNoUnresolvedDeliveries: async () => {},
    claimEmailDelivery: async () => {},
    confirmEmailDelivery: async () => {},
} });
mock.module('../../lib/deliverBatch.ts', { namedExports: {
    deliverBatch: async () => { deliveries++; },
} });
mock.module('../../sendRenderedEmail.tsx', { namedExports: {
    sendWishlistEmail: async () => { assert.fail('Tests must never send real emails'); },
} });
process.on('beforeExit', () => {
    console.log('RESULT:' + JSON.stringify({ payloads, deliveries, queueReads }));
});
await import(`../../${script}.ts`);
