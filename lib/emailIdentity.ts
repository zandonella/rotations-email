import type { EmailLogRecord } from './types.ts';

function identity(row: EmailLogRecord) {
    return JSON.stringify([row.UserID, row.ItemID, row.SaleID, row.SaleType,
        row.MythicSaleID, row.CatalogSaleID, row.SanctumSaleID, row.Profile.email]);
}

export function assertHydratedIdentities(original: EmailLogRecord[], hydrated: EmailLogRecord[]) {
    if (original.length !== hydrated.length || original.some((row, i) => identity(row) !== identity(hydrated[i]))) {
        throw new Error('Email rendering changed a queued recipient or sale identity; delivery stopped.');
    }
    if (original.some(row => !row.Profile?.email || (row.Profile.id && row.Profile.id !== row.UserID))) {
        throw new Error('Recipient profile does not match the queued user; delivery stopped.');
    }
    const identities = original.map(identity);
    if (new Set(identities).size !== identities.length) {
        throw new Error('Duplicate queue identities detected; delivery stopped.');
    }
}

export function assertConsistentRecipient(items: EmailLogRecord[]) {
    if (!items.length || items.some(item => !item.Profile?.email || (item.Profile.id && item.Profile.id !== item.UserID) || item.UserID !== items[0].UserID || item.Profile.email !== items[0].Profile.email)) {
        throw new Error('Mixed recipient identities detected; delivery stopped.');
    }
}

export function uniqueEmailItems(items: EmailLogRecord[]) {
    assertConsistentRecipient(items);
    const seen = new Set<string>();
    return items.filter(item => {
        if (seen.has(item.ItemID)) return false;
        seen.add(item.ItemID);
        return true;
    });
}
