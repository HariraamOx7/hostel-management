import React from 'react';
import { App } from 'antd';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,beforeAll,expect,it,vi } from 'vitest';
import ManagedOrdersWorkspace from './ManagedOrdersWorkspace';
import api from '../../services/api';
vi.mock('../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
vi.mock('../../context/PermissionContext',async importOriginal => ({ ...await importOriginal(), usePermissions:()=>({can:()=>true})}));
beforeAll(()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){} unobserve(){} disconnect(){}});
  window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
});
afterEach(()=>{cleanup();vi.clearAllMocks();});
it('opens the supplier dispatch panel and submits remaining quantities',async()=>{
  api.get.mockResolvedValue({data:{data:{id:7,code:'PO-7',supplier_name:'Vendor',inventory_name:'Boys',expected_at:new Date(Date.now()+3600000),status:'to_dispatch',total:500,goods_total:500,freight:0,freight_basis:'per_order',
    dispatches:[],lines:[{id:2,item_name:'Rice',unit:'kg',quantity:10,dispatched_quantity:0,cancelled_quantity:0,accepted_quantity:0,unit_rate:50}]}}});
  api.post.mockResolvedValue({data:{success:true}});
  render(<MemoryRouter><App><ManagedOrdersWorkspace page="orders/detail" id={7} role="supplier"/></App></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button',{name:'Dispatch'}));
  fireEvent.change(screen.getByLabelText('Shipment reference'),{target:{value:'SHIP-1'}});
  fireEvent.change(screen.getByLabelText('Expected arrival (IST)'),{target:{value:'2099-12-25T10:00'}});
  fireEvent.click(screen.getByRole('button',{name:'Confirm dispatch'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/procurement/orders/7/dispatch',expect.objectContaining({
    reference:'SHIP-1',lines:[{order_line_id:2,quantity:10}],submission_key:expect.any(String),
  })));
},30000);

it('reviews counted goods before posting a managed receipt',async()=>{
  api.get.mockResolvedValue({data:{data:{id:7,code:'PO-7',supplier_name:'Vendor',inventory_name:'Boys',expected_at:new Date(Date.now()+3600000),status:'dispatched',total:500,goods_total:500,freight:0,freight_basis:'per_order',
    dispatches:[],receipts:[],lines:[{id:2,item_name:'Rice',unit:'kg',quantity:10,dispatched_quantity:10,delivered_quantity:0,cancelled_quantity:0,accepted_quantity:0,current_stock:15,unit_rate:50}]}}});
  api.post.mockResolvedValue({data:{data:{code:'GRN-7'}}});
  render(<MemoryRouter><App><ManagedOrdersWorkspace page="orders/detail" id={7} role="mess"/></App></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button',{name:'Receive goods'}));
  expect(screen.getByRole('button',{name:'Review receipt'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Fill from dispatch'}));
  fireEvent.click(screen.getByRole('button',{name:'Review receipt'}));
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Confirm receipt'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/procurement/orders/7/receipts',expect.objectContaining({
    lines:[{order_line_id:2,delivered_quantity:10,refused_quantity:0,refusal_reason:''}],submission_key:expect.any(String),
  })));
},30000);

it('chooses rates in the comparison grid and previews only a complete selection',async()=>{
  const offer=(id,name,rate)=>({id,supplier_name:name,revision:1,eligible:true,freight:0,freight_basis:'per_order',delivery_days:2,lines:[{round_line_id:1,quantity:10,unit_rate:rate}]});
  api.get.mockResolvedValue({data:{data:{round:{id:3,status:'published',publication_version:1,closes_at:new Date(Date.now()-3600000)},
    lines:[{id:1,item_name:'Rice',unit:'kg',quantity:10}],offers:[offer(1,'Kaveri',52),offer(2,'Sri',50)],full:[],split:null,recommended:null}}});
  api.post.mockResolvedValue({data:{data:{total:500,fingerprint:'f',orders:[{}]}}});
  render(<MemoryRouter><App><ManagedOrdersWorkspace page="rounds/compare" id={3} role="admin"/></App></MemoryRouter>);
  const cell=await screen.findByRole('button',{name:/Rice from Sri at .* lowest rate/});
  expect(screen.getByText('Choose a rate for each item.')).toBeTruthy();
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(cell);
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/procurement/rounds/3/comparison/preview',{selection:[{round_line_id:1,quote_id:2,quantity:10}]},expect.anything()));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Review award'})).not.toBeDisabled());
},30000);
