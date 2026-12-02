import {mythicEmailsAllowed,deliverableEmailItems} from './lib/mythicPolicy.ts';
import { supabase } from './lib/supabase.ts';
import { DiscordLogger } from './lib/discordLogger.ts';
import { getPendingEmailLogs, groupEmailLogsByUser } from './lib/emailQueue.ts';
import type { EmailLogRecord } from './lib/types.ts';
import { sendWishlistEmail } from './sendRenderedEmail.tsx';
import Bottleneck from 'bottleneck';
import { createDeliveryJournal } from './lib/deliveryJournal.ts';
import { deliverBatch } from './lib/deliverBatch.ts';
import { fileURLToPath } from 'node:url';
import { assertNoUnresolvedDeliveries, claimEmailDelivery, confirmEmailDelivery } from './lib/emailClaims.ts';

const logger = new DiscordLogger('sendEmails');
const journal = createDeliveryJournal(fileURLToPath(new URL('./data/email-delivery-inflight.json', import.meta.url)));

async function processEmailLogs(logs: EmailLogRecord[]) {
    logs=deliverableEmailItems(logs,await mythicEmailsAllowed());
    if (!logs.length) return 0;
    await deliverBatch(logs, {journal,
        claim:(id,items)=>claimEmailDelivery(supabase,id,items),
        send:sendWishlistEmail,
        record:(items,id,messageId)=>confirmEmailDelivery(supabase,id,messageId,items.length)});
    console.log(
        `Processed email for user ${logs[0].UserID}: SENT (${logs.length} items)`,
    );
    return logs.length;
}

const limiter = new Bottleneck({
    minTime: 100,
    maxConcurrent: 1,
});

async function main() {
    if (process.env.PAUSE_ALL_EMAILS === 'true') {
        console.log('All email delivery is paused.');
        return {summary:'All email delivery is paused.',processedCount:0};
    }
    journal.assertClear();
    await assertNoUnresolvedDeliveries(supabase);
    const retired = await supabase.rpc('retire_ineligible_wishlist_email_logs');
    if (retired.error) throw new Error('Cannot validate current wishlist and offer eligibility; no emails sent.');
    console.log(`Retired ${retired.data} no-longer-eligible pending notifications.`);
    const pendingEmailLogs = await getPendingEmailLogs(supabase);
    const emailLogsByUser = groupEmailLogsByUser(pendingEmailLogs);

    let processedCount=0,processedItems=0;
    // Never schedule later recipients after an uncertain delivery failure.
    for (const logs of Object.values(emailLogsByUser)) {
        const count=await limiter.schedule(() => processEmailLogs(logs));
        if(count){processedCount++;processedItems+=count;}
    }

    const summary = `Processed ${
        processedCount
    } user emails containing ${processedItems} items.`;
    console.log(summary);
    return { summary, processedCount };
}

main()
    .then(async ({ summary, processedCount }) => {
        await logger.finish(summary, { notifySuccess: processedCount > 0 });
    })
    .catch(async (error: unknown) => {
        console.error('Unexpected error in sendEmails:', error);
        await logger.error('Unexpected error while sending wishlist emails.');
        await logger.finish();
        process.exitCode = 1;
    });
