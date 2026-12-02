import test from 'node:test';
import assert from 'node:assert/strict';
import { createMythicEmailPolicy, deliverableEmailItems } from '../lib/mythicPolicy.ts';

test('only a fresh verified pre-rollout status permits Mythic delivery', async () => {
    const time = Date.parse('2026-11-04T12:00:00Z');
    const status = { state:'upcoming', targetPatch:'26.22', region:'NA', mythicEmailsPaused:false, checkedAt:new Date(time).toISOString() };
    for (const [body, expected] of [[status, true], [{...status,state:'review',mythicEmailsPaused:true},false],
        [{...status,state:'checking'},false], [{...status,checkedAt:'2020-01-01'},false],
        [{...status,region:'PBE'},false], [{...status,targetPatch:'26.21'},false]] as const) {
        const policy = createMythicEmailPolicy({now:()=>time, fetchImpl:async()=>Response.json(body)});
        assert.equal(await policy({MYTHIC_STATUS_URL:'https://example.com/status'}), expected);
    }
});

test('outages hold Mythic items and manual hold wins over cached permission', async () => {
    const policy = createMythicEmailPolicy({fetchImpl:async()=>{throw new Error('offline');}});
    assert.equal(await policy({MYTHIC_STATUS_URL:'https://example.com/status'}),false);
    const held = createMythicEmailPolicy({fetchImpl:async()=>{assert.fail('Manual hold needs no lookup');}});
    assert.equal(await held({DISABLE_MYTHIC_EMAILS:'true'}),false);
});

test('delivery rechecks cached permission shortly after rollout', async () => {
    let time=Date.parse('2026-11-04T12:00:00Z'); let paused=false; let calls=0;
    const policy=createMythicEmailPolicy({now:()=>time,fetchImpl:async()=>{
        calls++; return Response.json({state:paused?'review':'upcoming',targetPatch:'26.22',region:'NA',mythicEmailsPaused:paused,checkedAt:new Date(time).toISOString()});
    }});
    const env={MYTHIC_STATUS_URL:'https://example.com/status'};
    assert.equal(await policy(env),true);
    assert.equal(await policy(env),true); assert.equal(calls,1);
    paused=true; time+=15_001;
    assert.equal(await policy(env),false);
});

test('a late pause holds Mythic items in mixed batches and retains other shop types', () => {
    const items = [{SaleType:'Mythic'}, {SaleType:'Catalog'}, {SaleType:'Sanctum'}] as any;
    assert.deepEqual(deliverableEmailItems(items, false), [items[1],items[2]]);
    assert.deepEqual(deliverableEmailItems(items, true), items);
    assert.deepEqual(deliverableEmailItems([items[0]], false), []);
    assert.equal(items.length,3, 'Held source rows are not mutated or marked sent');
});

test('operator schedule allows tonight reset, rejects later runs and closes after 25 minutes',async()=>{
 const cutoff=Date.parse('2026-11-04T00:01:00Z');let time=cutoff+60000;
 const policy=createMythicEmailPolicy({now:()=>time,fetchImpl:async()=>{assert.fail('Operator schedule does not depend on patch-marker lookup');}});
 const env={MYTHIC_EMAIL_LAST_ALLOWED_INGESTION_AT:new Date(cutoff).toISOString(),EMAIL_INGESTION_STARTED_AT:new Date(cutoff).toISOString()};
 assert.equal(await policy(env),true);
 assert.equal(await policy({...env,EMAIL_INGESTION_STARTED_AT:new Date(cutoff+59000).toISOString()}),true);
 assert.equal(await policy({...env,EMAIL_INGESTION_STARTED_AT:new Date(cutoff+60000).toISOString()}),false);
 assert.equal(await policy({...env,EMAIL_INGESTION_STARTED_AT:new Date(cutoff+3600000).toISOString()}),false);
 assert.equal(await policy({...env,DISABLE_MYTHIC_EMAILS:'true'}),false);
 assert.equal(await policy({...env,EMAIL_INGESTION_STARTED_AT:''}),false);
 time=cutoff+25*60000+1;assert.equal(await policy(env),false);
});
