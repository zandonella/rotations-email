export function validateIngestionMarker(marker,{now=Date.now(),checkConfig=false,runNow=false,previous}={}) {
 if(!marker||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(marker.runId))throw new Error('Invalid completed ingestion run ID.');
 const started=Date.parse(marker.startedAt),completed=Date.parse(marker.completedAt);
 if(!Number.isFinite(started)||!Number.isFinite(completed)||completed<started||completed-started>25*60_000)throw new Error('Invalid or incomplete ingestion completion marker.');
 if(!checkConfig&&(completed>now+60_000||started>now+60_000||now-completed>2*3600_000))throw new Error('Ingestion completion marker is stale or in the future.');
 if(!checkConfig&&!runNow&&new Date(started).getUTCMinutes()!==1)return false;
 if(!checkConfig&&!runNow&&previous&&(previous.runId===marker.runId||Date.parse(previous.startedAt)>=started))return false;
 return true;
}
