import fs from 'node:fs';
import {parseEnv} from 'node:util';
import {SESClient,SendEmailCommand} from '@aws-sdk/client-ses';
import {render} from '@react-email/components';
import React from 'react';
import Template from '../../emails/Wishlist-Notification.tsx';
export function createTestTransport({live=false,runId,artifactDir}){
 if(!/^[a-z0-9-]+$/.test(runId))throw new Error('Invalid test run ID');
 let count=0;const receipts=[];let client,source;
 if(live){
  // Only SES transport fields are used. No production DB settings enter the lab.
  const envFile=process.env.EMAIL_LAB_SES_ENV_FILE||new URL('../../../production/email.env',import.meta.url);
  const env=parseEnv(fs.readFileSync(envFile,'utf8'));
  for(const key of ['AWS_REGION','AWS_ACCESS_KEY','AWS_SECRET_KEY','FROM_EMAIL'])if(!env[key])throw new Error('SES test transport is not configured');
  source=env.FROM_EMAIL;
  client=new SESClient({region:env.AWS_REGION,maxAttempts:1,credentials:{accessKeyId:env.AWS_ACCESS_KEY,secretAccessKey:env.AWS_SECRET_KEY}});
 }
 return {receipts,async send(email,items,batchId){
  if(!new RegExp(`^email-lab-[1-3]-${runId}@rotations\\.lol$`).test(email))throw new Error('Test transport refuses non-allowlisted recipients');
  if(++count>3)throw new Error('Test transport refuses more than three messages');
  if(items.length!==1||items[0].CatalogItem.Name!=='[TEST] Shared Mythic Skin')throw new Error('Only the synthetic test item may be sent');
  const html=await render(React.createElement(Template,{items}));
  fs.writeFileSync(`${artifactDir}/test-email-${count}.html`,html,{mode:0o600});
  const subject=`[TEST ${count}/3] Rotations email lab — ${count===3?'simulated recording failure; no retry':'one item, one recipient'}`;
  const result=live?await client.send(new SendEmailCommand({Source:source,Destination:{ToAddresses:[email]},Message:{Subject:{Charset:'UTF-8',Data:subject},Body:{Html:{Charset:'UTF-8',Data:html}}},Tags:[{Name:'environment',Value:'isolated-email-lab'},{Name:'delivery_batch_id',Value:batchId}]})):{MessageId:`simulated-${count}`};
  const receipt={recipient:email,subject,batchId,messageId:result.MessageId,live,sentAt:new Date().toISOString()};receipts.push(receipt);
  fs.writeFileSync(`${artifactDir}/test-receipts.json`,JSON.stringify(receipts,null,2)+'\n',{mode:0o600});
  return {success:true,response:{MessageId:result.MessageId}};
 }};
}
