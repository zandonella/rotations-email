import {mythicEmailsAllowed} from './mythicPolicy.ts';
import { hydrateEmailRenderData, type RenderCacheOptions } from './emailRenderData.ts';
import { assertConsistentRecipient, assertHydratedIdentities } from './emailIdentity.ts';
import type { EmailLogRecord, EmailStatus } from './types.ts';

export async function getPendingEmailLogs(db: any, options: { source?: 'database' | 'api'; cache?: RenderCacheOptions; mythicAllowed?: boolean } = {}): Promise<EmailLogRecord[]> {
    const allowMythic=options.mythicAllowed ?? await mythicEmailsAllowed();
    const cache=options.cache ?? (process.env.EMAIL_PUBLIC_API_URL && process.env.EMAIL_PUBLIC_API_SECRET && process.env.EMAIL_INGESTION_STARTED_AT ? {
        url:process.env.EMAIL_PUBLIC_API_URL,secret:process.env.EMAIL_PUBLIC_API_SECRET,minCheckedAt:process.env.EMAIL_INGESTION_STARTED_AT,
    } : undefined);
    const useApi=options.source === 'api' || (options.source !== 'database' && Boolean(cache));
    if (useApi && !cache) throw new Error('Email API cache configuration is incomplete.');
    const columns=useApi
        ? 'UserID,ItemID,SaleID,SaleType,Status,SentAt,DeliveryBatchID,MythicSaleID,CatalogSaleID,SanctumSaleID,Profile!inner(id,email),MythicSale(OfferID)'
        : '*, CatalogItem(*), Profile!inner(*), MythicSale(*), CatalogSale(*), SanctumSale(*)';
    const logs: EmailLogRecord[] = [];
    for (let offset = 0; ; offset += 500) {
        let query = db.from('WishlistEmailLog')
            .select(columns)
            .eq('Status', 'PENDING').eq('Profile.EmailStatus', 'active').is('DeliveryBatchID', null);
        if (!allowMythic) query=query.neq('SaleType','Mythic');
        const {data,error}=await query.order('UserID').order('ItemID').order('SaleID').range(offset, offset + 499);
        if (error) throw new Error(`Error fetching pending wishlist email logs: ${error?.message || 'Expected one pending row'}`);
        logs.push(...data);
        if (data.length < 500) {
            assertHydratedIdentities(logs, logs);
            if (!useApi) return logs;
            const frozen=logs.map(row=>Object.freeze({...row,Profile:Object.freeze({...row.Profile}),
                ...(row.MythicSale?{MythicSale:Object.freeze({...row.MythicSale})}:{})}));
            const hydrated=await hydrateEmailRenderData(db,frozen,cache!);
            assertHydratedIdentities(frozen,hydrated);
            return hydrated;
        }
    }
}

export function groupEmailLogsByUser(emailLogs: EmailLogRecord[]): Record<string, EmailLogRecord[]> {
    const groups: Record<string, EmailLogRecord[]> = {};
    for (const log of emailLogs) (groups[log.UserID] ??= []).push(log);
    for (const group of Object.values(groups)) assertConsistentRecipient(group);
    return groups;
}

export async function updateEmailLogStatuses(db: any, logs: EmailLogRecord[], status: EmailStatus) {
    const sentAt = status === 'SENT' ? new Date().toISOString() : null;
    for (const log of logs) {
        const {data,error} = await db.from('WishlistEmailLog')
            .update({ Status: status, SentAt: sentAt })
            .eq('UserID', log.UserID).eq('ItemID', log.ItemID).eq('SaleID', log.SaleID)
            .eq('Status', 'PENDING').select('UserID,ItemID,SaleID');
        if (error || !data || data.length !== 1) throw new Error(`Error recording email delivery status: ${error?.message || 'Expected one pending row'}`);
    }
}
