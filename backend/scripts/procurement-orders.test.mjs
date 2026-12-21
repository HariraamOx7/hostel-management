import test from 'node:test';
import assert from 'node:assert/strict';
import {priceSelection,recommendations} from '../services/procurementOrders.js';

const fixture = {
  round:{id:1,publication_version:1},
  lines:[{id:1,item_id:1,unit_id:1,item_name:'Rice',unit:'kg',quantity:100},{id:2,item_id:2,unit_id:1,item_name:'Dal',unit:'kg',quantity:20}],
  allocations:[{id:1,round_line_id:1,inventory_id:1,inventory_name:'Boys',quantity:60},
    {id:2,round_line_id:1,inventory_id:1,inventory_name:'Boys',quantity:40},{id:3,round_line_id:2,inventory_id:1,inventory_name:'Boys',quantity:20}],
  offers:[{id:1,supplier_id:1,supplier_name:'A',store_id:1,eligible:true,freight:0,freight_basis:'per_order',delivery_days:2,
    lines:[{id:1,round_line_id:1,availability:'available',quantity:100,unit_rate:52},{id:2,round_line_id:2,availability:'available',quantity:20,unit_rate:100}]},
  {id:2,supplier_id:2,supplier_name:'B',store_id:2,eligible:true,freight:250,freight_basis:'per_order',delivery_days:3,
    lines:[{id:3,round_line_id:1,availability:'available',quantity:100,unit_rate:50},{id:4,round_line_id:2,availability:'unavailable',quantity:0,unit_rate:null}]}],
};
test('full offer costs less than lowest item rates plus freight',()=>{
  const result=recommendations(fixture);
  assert.equal(result.full[0].total,7200);
  assert.equal(result.split.total,7250);
  assert.equal(result.recommended.total,7200);
});
test('manual split preserves each request allocation and rejects over-allocation',()=>{
  const selection=[{quote_id:1,round_line_id:1,quantity:60},{quote_id:2,round_line_id:1,quantity:40},{quote_id:1,round_line_id:2,quantity:20}];
  const preview=priceSelection(fixture,selection);
  assert.equal(preview.orders.length,2);
  assert.deepEqual(preview.orders.flatMap(order=>order.lines.map(line=>[line.allocation_id,line.quantity])),[[1,60],[3,20],[2,40]]);
  assert.throws(()=>priceSelection(fixture,[{...selection[0],quantity:61},...selection.slice(1)]),/complete required quantity/);
});
