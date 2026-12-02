import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDeliveryJournal } from '../lib/deliveryJournal.ts';
import { deliverBatch } from '../lib/deliverBatch.ts';
const claim=async()=>{};
const logs=[{UserID:'one',ItemID:'item',SaleID:'sale-1',Profile:{email:'one@example.com'}},{UserID:'one',ItemID:'item',SaleID:'sale-2',Profile:{email:'one@example.com'}}] as any;

test('an accepted send with failed status recording blocks any retry and later recipients',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'email-journal-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'inflight.json');const journal=createDeliveryJournal(file);let sends=0;
 const send=async()=>{sends++;return {success:true,response:{MessageId:'test-receipt'}};};
 await assert.rejects(deliverBatch(logs,{journal,claim,send,record:async()=>{throw new Error('database offline');}}),/database offline/);
 const stored=JSON.parse(readFileSync(file,'utf8'));assert.equal(stored.phase,'accepted');assert.equal(stored.messageId,'test-receipt');assert.equal(stored.records.length,2);
 const restarted=createDeliveryJournal(file);
 await assert.rejects(deliverBatch(logs,{journal:restarted,claim,send,record:async()=>{}}),/requires review/);
 assert.equal(sends,1);
});

test('an unresolved send is retained for review and success records all original identities',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'email-journal-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const journal=createDeliveryJournal(join(dir,'inflight.json'));
 let recorded=0;
 await deliverBatch(logs,{journal,claim,send:async(email,items)=>{assert.equal(email,'one@example.com');assert.equal(items.length,1);return {success:true,response:{MessageId:'test'}};},record:async rows=>{recorded=rows.length;}});
 assert.equal(recorded,2);journal.assertClear();
 await assert.rejects(deliverBatch(logs,{journal,claim,send:async()=>({success:false}),record:async()=>{assert.fail('Unconfirmed delivery must not change queue statuses');}}),/uncertain/);
 assert.throws(()=>journal.assertClear(),/requires review/);
});
