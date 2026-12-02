import type { EmailLogRecord } from './types.ts';

export function createMythicEmailPolicy({ fetchImpl = fetch, now = Date.now } = {}) {
    let validUntil = 0;
    let allowed = false;
    let source = '';
    return async function mythicEmailsAllowed(env = process.env): Promise<boolean> {
        if (env.DISABLE_MYTHIC_EMAILS === 'true') return false;
        // Explicit operator schedule: finish the approved reset batch, hold later runs.
        if (env.MYTHIC_EMAIL_LAST_ALLOWED_INGESTION_AT) {
            const cutoff = Date.parse(env.MYTHIC_EMAIL_LAST_ALLOWED_INGESTION_AT);
            const started = Date.parse(env.EMAIL_INGESTION_STARTED_AT || '');
            return Number.isFinite(cutoff) && Number.isFinite(started) &&
                Math.floor(started / 60_000) <= Math.floor(cutoff / 60_000) && now() <= cutoff + 25 * 60_000;
        }
        let url: string;
        try {
            url = env.MYTHIC_STATUS_URL || new URL('/v1/status/mythic', env.EMAIL_PUBLIC_API_URL || 'https://api.rotations.lol').href;
        } catch { return false; }
        if (url === source && now() < validUntil) return allowed;
        source = url;
        allowed = false;
        try {
            const response = await fetchImpl(url, { signal: AbortSignal.timeout(5000), cache: 'no-store', redirect: 'error' });
            if (!response.ok) throw new Error('Status lookup failed');
            const body = await response.json();
            const age = now() - Date.parse(body.checkedAt);
            allowed = body.state === 'upcoming' && body.targetPatch === '26.22' && body.region === 'NA' &&
                body.mythicEmailsPaused === false && age >= -60_000 && age <= 120_000;
        } catch {
            console.warn('Mythic status could not be verified; holding Mythic email items.');
        }
        validUntil = now() + 15_000;
        return allowed;
    };
}

export const mythicEmailsAllowed = createMythicEmailPolicy();

export function deliverableEmailItems(items: EmailLogRecord[], allowMythic: boolean) {
    return allowMythic ? items : items.filter(item => item.SaleType !== 'Mythic');
}
