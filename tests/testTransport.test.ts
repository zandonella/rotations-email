import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createTestTransport} from '../scripts/lab/testTransport.mjs';
test('lab transport rejects external recipients and refuses a fourth test message',async t=>{
 const artifactDir=mkdtempSync(join(tmpdir(),'email-test-transport-'));t.after(()=>rmSync(artifactDir,{recursive:true,force:true}));
 const transport=createTestTransport({live:false,runId:'unit',artifactDir});
 const items:any=[{UserID:'one',ItemID:'item',SaleID:'sale',SaleType:'Mythic',Profile:{email:'email-lab-1-unit@rotations.lol'},CatalogItem:{Name:'[TEST] Shared Mythic Skin',ImageURL:null},MythicSale:{Price:100,Currency:'ME',SaleEndAt:'2099-01-01'}}];
 await assert.rejects(transport.send('outside@example.com',items,'batch'),/allowlisted/);
 await assert.rejects(transport.send('email-lab-1-unit@rotations.lol.evil',items,'batch'),/allowlisted/);
 for(let i=1;i<=3;i++)await transport.send(`email-lab-${i}-unit@rotations.lol`,items,`batch-${i}`);
 await assert.rejects(transport.send('email-lab-1-unit@rotations.lol',items,'batch-4'),/more than three/);
 assert.equal(transport.receipts.length,3);assert.ok(transport.receipts.every(r=>r.live===false));
});
