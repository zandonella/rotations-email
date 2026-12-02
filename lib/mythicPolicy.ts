import type { EmailLogRecord } from './types.ts';

// Send-time hold for Mythic Shop items. The database decides which Mythic
// offers can be queued at all (only shared featured offers that started after
// Mythic emails resumed; see mythic_sale_is_emailable in rotations-ingestion).
// This flag is an operator switch on top of that: DISABLE_MYTHIC_EMAILS=true
// keeps Mythic items out of every batch while other alerts continue.
export function mythicEmailsAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
    return env.DISABLE_MYTHIC_EMAILS !== 'true';
}

export function deliverableEmailItems(items: EmailLogRecord[], allowMythic: boolean) {
    return allowMythic ? items : items.filter(item => item.SaleType !== 'Mythic');
}
