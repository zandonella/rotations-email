import test from 'node:test';
import assert from 'node:assert/strict';
import {render} from '@react-email/components';
import React from 'react';
import Template from '../emails/Wishlist-Notification.tsx';
test('a missing cosmetic image cannot crash the email renderer',async()=>{
 const item:any={UserID:'test',ItemID:'item',SaleID:'sale',SaleType:'Mythic',CatalogItem:{Name:'Synthetic missing-image item',ImageURL:null},Profile:{id:'test',email:'email-lab-null@rotations.lol'},MythicSale:{Price:100,Currency:'ME',SaleEndAt:'2099-01-01T00:00:00Z'}};
 const html=await render(React.createElement(Template,{items:[item]}));
 assert.ok(html.includes('Synthetic missing-image item'));assert.ok(!html.includes('src="null"'));
});
