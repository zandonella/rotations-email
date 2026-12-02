import { supabase } from './lib/supabase.ts';
import { DiscordLogger } from './lib/discordLogger.ts';
const logger = new DiscordLogger('pullSales');
async function main() {
    if (process.env.PAUSE_ALL_EMAILS === 'true') return {summary:'All email delivery is paused; no alerts queued.',queuedCount:0};
    const {data,error}=await supabase.rpc('queue_wishlist_sale_emails');
    if(error || !Number.isSafeInteger(data) || data<0) throw new Error('Cannot queue wishlist sale emails.');
    console.log(`Queued ${data} new wishlist email items.`);
    return {summary:`Queued ${data} new wishlist email items.`,queuedCount:data};
}
main().then(async ({summary,queuedCount})=>{await logger.finish(summary,{notifySuccess:queuedCount>0});}).catch(async error=>{
    console.error('Unexpected error in pullSales:',error);
    await logger.error('Unexpected error while pulling wishlist sale email logs.');
    await logger.finish();process.exitCode=1;
});
