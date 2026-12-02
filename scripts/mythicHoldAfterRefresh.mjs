import fs from 'node:fs';
import {parseEnv} from 'node:util';
export function holdMythicAfterRefresh({marker,envFile,auditPath,now=()=>new Date().toISOString()}) {
 const content=fs.readFileSync(envFile,'utf8');const env=parseEnv(content);
 if(!env.MYTHIC_EMAIL_LAST_ALLOWED_INGESTION_AT)return false;
 const cutoff=Date.parse(env.MYTHIC_EMAIL_LAST_ALLOWED_INGESTION_AT),started=Date.parse(marker.startedAt);
 if(!Number.isFinite(cutoff)||!Number.isFinite(started))throw new Error('Invalid Mythic refresh hold schedule');
 if(Math.floor(started/60_000)<Math.floor(cutoff/60_000))return false;
 if(env.DISABLE_MYTHIC_EMAILS!=='true'){
  const replacement=/^DISABLE_MYTHIC_EMAILS=.*$/m.test(content)?content.replace(/^DISABLE_MYTHIC_EMAILS=.*$/m,'DISABLE_MYTHIC_EMAILS=true'):content.trimEnd()+'\nDISABLE_MYTHIC_EMAILS=true\n';
  fs.writeFileSync(envFile+'.mythic-hold.tmp',replacement,{mode:0o600});fs.renameSync(envFile+'.mythic-hold.tmp',envFile);
 }
 fs.writeFileSync(auditPath,JSON.stringify({pausedAt:now(),reason:'after-completed-refresh-email-batch',runId:marker.runId,startedAt:marker.startedAt,lastAllowedIngestionAt:env.MYTHIC_EMAIL_LAST_ALLOWED_INGESTION_AT})+'\n',{mode:0o600});
 return true;
}
