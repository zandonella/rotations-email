import type { EmailLogRecord, CatalogItemRecord, CatalogSaleRecord, MythicSaleRecord, SanctumSaleRecord } from './types.ts';

export type CacheEvent = { reason: string; requested: number; returned?: number; status?: number };
export type RenderCacheOptions = { url: string; secret: string; minCheckedAt: string;
    fetchImpl?: typeof fetch; observe?: (event: CacheEvent) => void };
type RenderData = Readonly<{
    CatalogItem: Readonly<Pick<CatalogItemRecord,'Name'|'ImageURL'>>;
    CatalogSale?: Readonly<Pick<CatalogSaleRecord,'NormalPrice'|'SalePrice'|'PercentOff'|'Currency'|'SaleEndAt'>>;
    MythicSale?: Readonly<Pick<MythicSaleRecord,'Price'|'Currency'|'SaleEndAt'>>;
    SanctumSale?: Readonly<Pick<SanctumSaleRecord,'Rarity'|'ChasePityThreshold'|'SaleEndAt'>>;
}>;
const key = (row: Pick<EmailLogRecord, 'SaleType' | 'SaleID' | 'ItemID'>) => JSON.stringify([row.SaleType,row.SaleID,row.ItemID]);
const validDate = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const validMoney = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

// This is the only shared data type. Recipient and queue fields cannot enter it.
function sanitize(row: any): RenderData | null {
    if (!row?.CatalogItem || typeof row.CatalogItem.Name !== 'string' || !row.CatalogItem.Name ||
        !(row.CatalogItem.ImageURL === null || typeof row.CatalogItem.ImageURL === 'string')) return null;
    const CatalogItem=Object.freeze({Name:row.CatalogItem.Name as string,ImageURL:row.CatalogItem.ImageURL as string|null});
    if (row.SaleType === 'Mythic') {
        const sale=row.MythicSale;
        if (!sale || !validMoney(sale.Price) || typeof sale.Currency !== 'string' || !sale.Currency || !validDate(sale.SaleEndAt)) return null;
        return Object.freeze({CatalogItem,MythicSale:Object.freeze({Price:sale.Price,Currency:sale.Currency,SaleEndAt:sale.SaleEndAt})});
    } else if (row.SaleType === 'Catalog') {
        const sale=row.CatalogSale;
        if (!sale || !validMoney(sale.NormalPrice) || !validMoney(sale.SalePrice) || !validMoney(sale.PercentOff) || typeof sale.Currency !== 'string' || !sale.Currency || !validDate(sale.SaleEndAt)) return null;
        return Object.freeze({CatalogItem,CatalogSale:Object.freeze({NormalPrice:sale.NormalPrice,SalePrice:sale.SalePrice,PercentOff:sale.PercentOff,Currency:sale.Currency,SaleEndAt:sale.SaleEndAt})});
    } else if (row.SaleType === 'Sanctum') {
        const sale=row.SanctumSale;
        if (!sale || !['EXALTED','MYTHIC_VARIANT'].includes(sale.Rarity) || !Number.isSafeInteger(sale.ChasePityThreshold) || sale.ChasePityThreshold <= 0 || !validDate(sale.SaleEndAt)) return null;
        return Object.freeze({CatalogItem,SanctumSale:Object.freeze({Rarity:sale.Rarity,ChasePityThreshold:sale.ChasePityThreshold,SaleEndAt:sale.SaleEndAt})});
    } else return null;
}

async function readUnique(db: any, table: string, column: string, ids: string[], columns: string) {
    const result = new Map<string,any>();
    for (let offset=0;offset<ids.length;offset+=100) {
        const {data,error}=await db.from(table).select(columns).in(column,ids.slice(offset,offset+100));
        if (error || !Array.isArray(data)) throw new Error(`Email rendering lookup failed for ${table}; no email should be sent.`);
        for (const row of data) result.set(row[column],row);
    }
    return result;
}

export async function hydrateEmailRenderData(db: any, identities: EmailLogRecord[], options: RenderCacheOptions): Promise<EmailLogRecord[]> {
    if (!identities.length) return identities;
    const unique=new Map(identities.map(row=>[key(row),row]));
    const resolved=new Map<string,RenderData>();
    const observe=options.observe ?? (event=>console.log('Email render cache:',JSON.stringify(event)));
    const entries=[...unique.values()];
    for (let offset=0;offset<entries.length;offset+=300) {
        const batch=entries.slice(offset,offset+300);
        try {
            if (!validDate(options.minCheckedAt)) throw new Error('Invalid cache confirmation boundary');
            const response=await (options.fetchImpl ?? fetch)(new URL('/internal/email-data',options.url),{
                method:'POST',headers:{Authorization:`Bearer ${options.secret}`,'Content-Type':'application/json'},
                body:JSON.stringify({minCheckedAt:options.minCheckedAt,records:batch.map(row=>({ItemID:row.ItemID,SaleID:row.SaleID,SaleType:row.SaleType,OfferID:row.MythicSale?.OfferID}))}),
                signal:AbortSignal.timeout(5000),redirect:'error',
            });
            if (!response.ok) {
                observe({reason:'http_error',status:response.status,requested:batch.length});
                await response.body?.cancel();continue;
            }
            const body=await response.json();
            if (!validDate(body.checkedAt) || Date.parse(body.checkedAt)<Date.parse(options.minCheckedAt) || Date.parse(body.checkedAt)>Date.now()+60_000 || !Array.isArray(body.records)) {
                observe({reason:'stale_or_invalid_response',requested:batch.length});continue;
            }
            const allowed=new Set(batch.map(key));
            const conflicting=new Set<string>();
            for (const row of body.records) {
                if (!row || typeof row !== 'object') continue;
                const rowKey=key(row);const safe=sanitize(row);
                if (!allowed.has(rowKey) || !safe) continue;
                if (resolved.has(rowKey) && JSON.stringify(resolved.get(rowKey))!==JSON.stringify(safe)) {conflicting.add(rowKey);continue;}
                resolved.set(rowKey,safe);
            }
            for (const rowKey of conflicting) resolved.delete(rowKey);
            observe({reason:'cache_response',requested:batch.length,returned:batch.filter(row=>resolved.has(key(row))).length,status:200});
        } catch (error) {
            const reason=error instanceof Error && ['TimeoutError','AbortError'].includes(error.name) ? 'timeout' : error instanceof SyntaxError ? 'invalid_json' : 'request_failed';
            observe({reason,requested:batch.length});
        }
    }
    const missing=entries.filter(row=>!resolved.has(key(row)));
    if (missing.length) {
        // Read shared catalog/sale tables, never recipient rows. IDs are deduplicated.
        const items=await readUnique(db,'CatalogItem','ItemID',[...new Set(missing.map(row=>row.ItemID))],'ItemID,Name,ImageURL');
        for (const [kind,table,columns] of [
            ['Mythic','MythicSale','SaleID,OfferID,Price,Currency,SaleEndAt'],
            ['Catalog','CatalogSale','SaleID,NormalPrice,SalePrice,PercentOff,Currency,SaleEndAt'],
            ['Sanctum','SanctumSale','SaleID,Rarity,ChasePityThreshold,SaleEndAt'],
        ]) {
            const rows=missing.filter(row=>row.SaleType===kind);
            const sales=await readUnique(db,table,'SaleID',[...new Set(rows.map(row=>row.SaleID))],columns);
            for (const row of rows) {
                const safe=sanitize({SaleType:kind,CatalogItem:items.get(row.ItemID),[table]:sales.get(row.SaleID)});
                if (safe) resolved.set(key(row),safe);
            }
        }
        observe({reason:'database_fallback',requested:missing.length,returned:missing.filter(row=>resolved.has(key(row))).length});
    }
    return identities.map(identity=>{
        const render=resolved.get(key(identity));
        if (!render) throw new Error('Email rendering data is incomplete; no email should be sent.');
        // Explicit fields only: never spread an API or database response over identity.
        return {...identity,CatalogItem:render.CatalogItem,
            ...(render.CatalogSale?{CatalogSale:render.CatalogSale}:{}),
            ...(render.MythicSale?{MythicSale:{...render.MythicSale,OfferID:identity.MythicSale?.OfferID}}:{}),
            ...(render.SanctumSale?{SanctumSale:render.SanctumSale}:{})} as EmailLogRecord;
    });
}
