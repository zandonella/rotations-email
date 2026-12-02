import type { EmailLogRecord } from './types.ts';
import { assertConsistentRecipient } from './emailIdentity.ts';

export async function assertNoUnresolvedDeliveries(db: any) {
    const {data,error}=await db.from('WishlistEmailDeliveryBatch').select('BatchID').neq('State','RECORDED').limit(1);
    if(error || !data || data.length)throw new Error('An earlier delivery is unconfirmed; email delivery is blocked pending review.');
}

export async function claimEmailDelivery(db:any,id:string,logs:EmailLogRecord[]) {
    assertConsistentRecipient(logs);
    const records=logs.map(({UserID,ItemID,SaleID})=>({UserID,ItemID,SaleID}));
    const {data,error}=await db.rpc('claim_wishlist_email_delivery',{batch_id:id,recipient_id:logs[0].UserID,recipient_email:logs[0].Profile.email,records});
    if(error || data!==logs.length)throw new Error('Email delivery claim failed; nothing should be sent.');
}

export async function confirmEmailDelivery(db:any,id:string,messageId:string,count:number) {
    const {data,error}=await db.rpc('confirm_wishlist_email_delivery',{batch_id:id,message_id:messageId});
    if(error || data!==count)throw new Error('SES accepted the email but recording its receipt failed; delivery is blocked pending review.');
}
