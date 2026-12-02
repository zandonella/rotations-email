import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { EmailLogRecord } from './types.ts';

export function createDeliveryJournal(file: string) {
    return {
        assertClear() {
            if (existsSync(file)) throw new Error('An earlier email delivery requires review; automatic delivery is blocked.');
        },
        begin(logs: EmailLogRecord[]) {
            mkdirSync(dirname(file), {recursive:true,mode:0o700});
            const id = randomUUID();
            writeFileSync(file, JSON.stringify({id,phase:'attempting',createdAt:new Date().toISOString(),
                recipient:logs[0].Profile.email, records:logs.map(({UserID,ItemID,SaleID})=>({UserID,ItemID,SaleID}))},null,2)+'\n', {flag:'wx',mode:0o600});
            return id;
        },
        accepted(id: string, messageId?: string) {
            const entry = JSON.parse(readFileSync(file,'utf8'));
            if (entry.id !== id) throw new Error('Email delivery journal identity mismatch.');
            writeFileSync(file+'.tmp', JSON.stringify({...entry,phase:'accepted',messageId:messageId ?? null,acceptedAt:new Date().toISOString()},null,2)+'\n',{mode:0o600});
            renameSync(file+'.tmp',file);
        },
        finish(id: string) {
            const entry=JSON.parse(readFileSync(file,'utf8'));
            if(entry.id!==id)throw new Error('Email delivery journal identity mismatch.');
            unlinkSync(file);
        },
    };
}
