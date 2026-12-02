import test from 'node:test';
import assert from 'node:assert/strict';
import {hydrateEmailRenderData} from '../lib/emailRenderData.ts';
import {assertHydratedIdentities} from '../lib/emailIdentity.ts';
import {groupEmailLogsByUser} from '../lib/emailQueue.ts';
const item='90000000-0000-4000-8000-000000000100',sale='90000000-0000-4000-8000-000000000200',offer='90000000-0000-4000-8000-000000000201';
const rows=()=>Array.from({length:13},(_,i)=>({UserID:`user-${i}`,ItemID:item,SaleID:sale,SaleType:'Mythic',Status:'PENDING',SentAt:null,MythicSaleID:sale,Profile:{id:`user-${i}`,email:`email-lab-${i}@rotations.lol`},MythicSale:{OfferID:offer}})) as any;
const render={ItemID:item,SaleID:sale,SaleType:'Mythic',CatalogItem:{Name:'Skin',ImageURL:null},MythicSale:{Price:100,Currency:'ME',SaleEndAt:'2099-01-01'}};
const base={url:'http://127.0.0.1:1',secret:'test',minCheckedAt:'2026-10-28T00:00:00Z'};
function fallbackDb(){
 const reads:{table:string;ids:string[]}[]=[];
 return {reads,from(table:string){assert.ok(['CatalogItem','MythicSale'].includes(table),'Fallback must never read profiles or recipient rows');return {select(columns:string){assert.ok(!columns.includes('*'));return this;},in(_column:string,ids:string[]){reads.push({table,ids});return Promise.resolve({data:table==='CatalogItem'?[{ItemID:item,...render.CatalogItem}]:[{SaleID:sale,OfferID:offer,...render.MythicSale}],error:null});}};}};
}
test('shared API details cannot overwrite thirteen original recipient identities',async()=>{
 const original=rows();let requested=0;
 const result=await hydrateEmailRenderData({from(){assert.fail('Fresh cache needs no fallback');}},original,{...base,observe(){},fetchImpl:async(_url,init)=>{
  const body=JSON.parse(String(init?.body));requested=body.records.length;
  assert.ok(body.records.every((r:any)=>!('UserID'in r)&&!('Profile'in r)));
  return Response.json({checkedAt:'2026-10-28T00:01:00Z',records:[{...render,UserID:'wrong',Profile:{id:'wrong',email:'wrong@example.com'},Status:'SENT',DeliveryBatchID:'wrong',MythicSaleID:'wrong'}]});
 }});
 assert.equal(requested,1);assertHydratedIdentities(original,result);
 assert.equal(Object.keys(groupEmailLogsByUser(result)).length,13);
 assert.ok(result.every(row=>row.Status==='PENDING' && row.MythicSaleID===sale && row.MythicSale?.OfferID===offer));
});
test('stale, unavailable, malformed and conflicting cache data use only unique public-table lookups',async()=>{
 const fetchers=[
  async()=>new Response('',{status:409}),
  async()=>{throw new Error('offline');},
  async()=>Response.json({checkedAt:'2020-01-01',records:[render]}),
  async()=>Response.json({checkedAt:'2099-01-01',records:[render]}),
  async()=>Response.json({checkedAt:'2026-10-28T00:01:00Z',records:[]}),
  async()=>Response.json({checkedAt:'2026-10-28T00:01:00Z',records:[{...render,MythicSale:{...render.MythicSale,Price:'invalid'}}]}),
  async()=>Response.json({checkedAt:'2026-10-28T00:01:00Z',records:[render,{...render,MythicSale:{...render.MythicSale,Price:1}}]}),
 ];
 for(const fetchImpl of fetchers){
  const db=fallbackDb();const original=rows();const events:any[]=[];
  const result=await hydrateEmailRenderData(db,original,{...base,fetchImpl,observe:event=>events.push(event)});
  assertHydratedIdentities(original,result);assert.equal(Object.keys(groupEmailLogsByUser(result)).length,13);
  assert.deepEqual(db.reads.map(read=>read.ids.length),[1,1]);
  assert.ok(result.every(row=>row.MythicSale?.Price===100));
  assert.ok(events.some(event=>event.reason==='database_fallback'));
 }
});
test('incomplete database render data stops before delivery',async()=>{
 const db={from(){return {select(){return this;},in(){return Promise.resolve({data:[],error:null});}};}};
 await assert.rejects(hydrateEmailRenderData(db,rows(),{...base,observe(){},fetchImpl:async()=>new Response('',{status:503})}),/incomplete/);
});

test('Catalog and Sanctum cache records retain recipient identity and render only allowed fields',async()=>{
 for(const kind of ['Catalog','Sanctum']){
  const original=rows().map((row:any)=>({...row,SaleType:kind}));
  const saleData=kind==='Catalog'?{CatalogSale:{NormalPrice:200,SalePrice:100,PercentOff:50,Currency:'RP',SaleEndAt:'2099-01-01'}}:{SanctumSale:{Rarity:'EXALTED',ChasePityThreshold:80,SaleEndAt:'2099-01-01'}};
  const record={...render,SaleType:kind,...saleData};
  const result=await hydrateEmailRenderData({from(){assert.fail('No fallback needed');}},original,{...base,observe(){},fetchImpl:async()=>Response.json({checkedAt:'2026-10-28T00:01:00Z',records:[record]})});
  assertHydratedIdentities(original,result);assert.equal(Object.keys(groupEmailLogsByUser(result)).length,13);
  assert.ok(Object.isFrozen(result[0].CatalogItem));
 }
});

test('large fallbacks cap each shared-table ID query at one hundred',async()=>{
 const original=Array.from({length:501},(_,i)=>({...rows()[0],ItemID:`item-${i}`,SaleID:`sale-${i}`}));
 const sizes:number[]=[];
 const db={from(table:string){return {select(){return this;},in(_column:string,ids:string[]){sizes.push(ids.length);return Promise.resolve({data:ids.map(id=>table==='CatalogItem'?{ItemID:id,Name:'Skin',ImageURL:null}:{SaleID:id,...render.MythicSale}),error:null});}};}};
 const result=await hydrateEmailRenderData(db,original,{...base,observe(){},fetchImpl:async()=>new Response('',{status:503})});
 assertHydratedIdentities(original,result);assert.equal(result.length,501);
 assert.equal(sizes.length,12);assert.ok(sizes.every(size=>size<=100));
});
