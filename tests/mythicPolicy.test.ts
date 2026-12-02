import test from 'node:test';
import assert from 'node:assert/strict';
import { deliverableEmailItems, mythicEmailsAllowed } from '../lib/mythicPolicy.ts';

test('Mythic items are allowed unless the operator hold is set', () => {
    assert.equal(mythicEmailsAllowed({}), true);
    assert.equal(mythicEmailsAllowed({ DISABLE_MYTHIC_EMAILS: 'false' }), true);
    assert.equal(mythicEmailsAllowed({ DISABLE_MYTHIC_EMAILS: 'true' }), false);
});

test('a hold removes only Mythic items from mixed batches', () => {
    const items = [{SaleType:'Mythic'}, {SaleType:'Catalog'}, {SaleType:'Sanctum'}] as any;
    assert.deepEqual(deliverableEmailItems(items, false), [items[1],items[2]]);
    assert.deepEqual(deliverableEmailItems(items, true), items);
    assert.deepEqual(deliverableEmailItems([items[0]], false), []);
    assert.equal(items.length,3, 'Held source rows are not mutated or marked sent');
});
