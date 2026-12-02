import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
function fixture(t){
    const base=fs.mkdtempSync(path.join(os.tmpdir(),'hourly-email-test-'));
    t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
    const root=path.join(base,'rotations-email');
    for(const dir of ['scripts','node_modules/.bin','data'])fs.mkdirSync(path.join(root,dir),{recursive:true});
    const production=path.join(base,'production');
    const marker=path.join(production,'rotations-ingestion/data/run/email-pull.json');
    fs.mkdirSync(path.dirname(marker),{recursive:true});
    fs.copyFileSync(new URL('../scripts/hourlyBatch.mjs',import.meta.url),path.join(root,'scripts/hourlyBatch.mjs'));
    fs.copyFileSync(new URL('../scripts/ingestionMarker.mjs',import.meta.url),path.join(root,'scripts/ingestionMarker.mjs'));
    fs.copyFileSync(new URL('../scripts/reportBatch.mjs',import.meta.url),path.join(root,'scripts/reportBatch.mjs'));
    fs.writeFileSync(path.join(root,'node_modules/.bin/tsx'),`#!/usr/bin/env node\nconst fs=require('node:fs');fs.appendFileSync('calls',process.argv[2]+'\\n');console.log('mock batch log');if(fs.existsSync('fail')&&process.argv[2]==='pullSales.ts')process.exit(1);`,{mode:0o700});
    fs.writeFileSync(path.join(production,'email.env'),['SUPABASE_URL','SUPABASE_KEY','AWS_ACCESS_KEY','AWS_SECRET_KEY','AWS_REGION','FROM_EMAIL'].map(k=>`${k}=test`).join('\n'));
    return {root,marker,production,run:(...args)=>spawnSync(process.execPath,[path.join(root,'scripts/hourlyBatch.mjs'),...args],{encoding:'utf8'}),calls:()=>fs.existsSync(path.join(root,'calls'))?fs.readFileSync(path.join(root,'calls'),'utf8'):''};
}
test(':01 completion queues then sends then uploads, and does not resend the same completed batch',t=>{
    const f=fixture(t);fs.writeFileSync(f.marker,JSON.stringify(markerFor(1)));
    assert.equal(f.run().status,0);assert.equal(f.calls(),'pullSales.ts\nsendEmails.ts\nuploadLogFile.ts\n');
    assert.equal(f.run().status,0);assert.equal(f.calls(),'pullSales.ts\nsendEmails.ts\nuploadLogFile.ts\n');
});
test('half-hour completions do not queue or send',t=>{
    const f=fixture(t);fs.writeFileSync(f.marker,JSON.stringify(markerFor(30)));
    assert.equal(f.run().status,0);assert.equal(f.calls(),'');
});
test('queue failure prevents sending, retains a log, and uploads that failure log',t=>{
    const f=fixture(t);fs.writeFileSync(f.marker,JSON.stringify(markerFor(1)));fs.writeFileSync(path.join(f.root,'fail'),'');
    assert.equal(f.run().status,1);assert.equal(f.calls(),'pullSales.ts\nuploadLogFile.ts\n');
    assert.equal(fs.existsSync(path.join(f.root,'data/last-hourly-batch.json')),false);
});
test('missing credentials prevents queue mutation or delivery',t=>{
    const f=fixture(t);fs.writeFileSync(f.marker,JSON.stringify(markerFor(1)));fs.writeFileSync(path.join(f.production,'email.env'),'');
    assert.equal(f.run().status,1);assert.equal(f.calls(),'uploadLogFile.ts\n');
    const logFiles=fs.readdirSync(path.join(f.root,'data/logs'));
    assert.match(fs.readFileSync(path.join(f.root,'data/logs',logFiles[0]),'utf8'),/Email configuration missing/);
});

test('configuration check uploads a log without sending, queuing, or consuming a batch slot',t=>{
    const f=fixture(t);fs.writeFileSync(f.marker,JSON.stringify(markerFor(30)));
    assert.equal(f.run('--check-config').status,0);assert.equal(f.calls(),'uploadLogFile.ts\n');
    assert.equal(fs.existsSync(path.join(f.root,'data/last-hourly-batch.json')),false);
});

test('manual batch follows the same queue/send/upload order without consuming the hourly slot',t=>{
    const f=fixture(t);fs.writeFileSync(f.marker,JSON.stringify(markerFor(30)));
    assert.equal(f.run('--run-now').status,0);assert.equal(f.calls(),'pullSales.ts\nsendEmails.ts\nuploadLogFile.ts\n');
    assert.equal(fs.existsSync(path.join(f.root,'data/last-hourly-batch.json')),false);
});


test('sender receives the API destination and this ingestion slot as its freshness boundary',t=>{
 const f=fixture(t);const marker=markerFor(1);const {startedAt}=marker;
 fs.writeFileSync(f.marker,JSON.stringify(marker));
 fs.writeFileSync(path.join(f.production,'ingestion.env'),'ROTATIONS_API_REFRESH_URL=http://127.0.0.1:3003/internal/refresh\nROTATIONS_API_REFRESH_SECRET=lab-secret\n');
 fs.writeFileSync(path.join(f.root,'node_modules/.bin/tsx'),`#!/usr/bin/env node\nconst fs=require('node:fs');if(process.argv[2]==='sendEmails.ts')fs.writeFileSync('cache-config.json',JSON.stringify({url:process.env.EMAIL_PUBLIC_API_URL,secretConfigured:process.env.EMAIL_PUBLIC_API_SECRET==='lab-secret',startedAt:process.env.EMAIL_INGESTION_STARTED_AT}));`,{mode:0o700});
 assert.equal(f.run().status,0);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.root,'cache-config.json'),'utf8')),{url:'http://127.0.0.1:3003/internal/refresh',secretConfigured:true,startedAt});
});

function markerFor(minute){const date=new Date(Date.now()-3600000);date.setUTCMinutes(minute,0,0);return {runId:randomUUID(),startedAt:date.toISOString(),completedAt:new Date(date.getTime()+61000).toISOString()};}
test('invalid, incomplete, stale and future markers never queue or send',t=>{
 for(const modify of [m=>{delete m.completedAt;},m=>{m.runId='bad';},m=>{m.completedAt=new Date(Date.now()+120000).toISOString();},m=>{m.startedAt=new Date(Date.now()-4*3600000).toISOString();m.completedAt=m.startedAt;}]){
  const f=fixture(t);const m=markerFor(1);modify(m);fs.writeFileSync(f.marker,JSON.stringify(m));assert.equal(f.run().status,1);assert.equal(f.calls(),'');
 }
});
test('delayed successful :01 completion runs once and duplicate run IDs do not resend',t=>{
 const f=fixture(t);const m=markerFor(1);m.completedAt=new Date(Date.parse(m.startedAt)+12*60000).toISOString();fs.writeFileSync(f.marker,JSON.stringify(m));assert.equal(f.run().status,0);assert.equal(f.run().status,0);assert.equal(f.calls(),'pullSales.ts\nsendEmails.ts\nuploadLogFile.ts\n');
});


// The monitor reads linux_email_status; scheduled batches must report it.
function mockReporter(f,{exitCode=0}={}){
 fs.writeFileSync(path.join(f.root,'scripts/reportBatch.mjs'),`import fs from 'node:fs';fs.appendFileSync('calls','report:'+process.argv[2]+':'+process.env.EMAIL_RUN_ID+'\\n');process.exit(${exitCode});`);
}
test('scheduled batches report running then ok around queue and send',t=>{
 const f=fixture(t);mockReporter(f);const m=markerFor(1);fs.writeFileSync(f.marker,JSON.stringify(m));
 assert.equal(f.run().status,0);
 assert.equal(f.calls(),`report:running:${m.runId}\npullSales.ts\nsendEmails.ts\nreport:ok:${m.runId}\nuploadLogFile.ts\n`);
});
test('a failed scheduled batch reports error and still fails',t=>{
 const f=fixture(t);mockReporter(f);const m=markerFor(1);fs.writeFileSync(f.marker,JSON.stringify(m));fs.writeFileSync(path.join(f.root,'fail'),'');
 assert.equal(f.run().status,1);
 assert.equal(f.calls(),`report:running:${m.runId}\npullSales.ts\nreport:error:${m.runId}\nuploadLogFile.ts\n`);
});
test('manual and configuration-check runs never report status',t=>{
 const f=fixture(t);mockReporter(f);fs.writeFileSync(f.marker,JSON.stringify(markerFor(30)));
 assert.equal(f.run('--run-now').status,0);assert.equal(f.run('--check-config').status,0);
 assert.doesNotMatch(f.calls(),/report:/);
});
test('a failing status write is logged but never blocks or fails sending',t=>{
 const f=fixture(t);mockReporter(f,{exitCode:1});fs.writeFileSync(f.marker,JSON.stringify(markerFor(1)));
 assert.equal(f.run().status,0);assert.match(f.calls(),/pullSales\.ts\nsendEmails\.ts\n/);
 const log=fs.readdirSync(path.join(f.root,'data/logs')).map(n=>fs.readFileSync(path.join(f.root,'data/logs',n),'utf8')).join('');
 assert.match(log,/WARNING: Email status publication failed \(running\)/);assert.match(log,/WARNING: Email status publication failed \(ok\)/);
});
