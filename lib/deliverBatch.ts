import type { EmailLogRecord } from './types.ts';
import { assertConsistentRecipient, uniqueEmailItems } from './emailIdentity.ts';
import type { createDeliveryJournal } from './deliveryJournal.ts';

export async function deliverBatch(logs: EmailLogRecord[], dependencies: {
    journal: ReturnType<typeof createDeliveryJournal>;
    claim: (id:string, logs:EmailLogRecord[]) => Promise<void>;
    send: (email:string, items:EmailLogRecord[], batchId:string) => Promise<{success:boolean;response?:{MessageId?:string}}>;
    record: (logs:EmailLogRecord[], id:string, messageId:string) => Promise<void>;
}) {
    assertConsistentRecipient(logs);
    dependencies.journal.assertClear();
    const id=dependencies.journal.begin(logs);
    await dependencies.claim(id,logs);
    const result=await dependencies.send(logs[0].Profile.email,uniqueEmailItems(logs),id);
    if(!result.success || !result.response?.MessageId)throw new Error('Email delivery failed or is uncertain; automatic delivery is blocked pending review.');
    dependencies.journal.accepted(id,result.response?.MessageId);
    // Keep the journal if status recording fails. The next run must not resend.
    await dependencies.record(logs,id,result.response.MessageId);
    dependencies.journal.finish(id);
}
