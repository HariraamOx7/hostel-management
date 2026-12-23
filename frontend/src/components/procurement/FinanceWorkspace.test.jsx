import React from 'react';
import { App } from 'antd';
import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,beforeAll,expect,it,vi } from 'vitest';
import FinanceWorkspace from './FinanceWorkspace';
import api from '../../services/api';

vi.mock('../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
vi.mock('../../context/PermissionContext',async importOriginal => ({ ...await importOriginal(), usePermissions:()=>({can:()=>true})}));
beforeAll(()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){} unobserve(){} disconnect(){}});
  window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
});
afterEach(()=>{cleanup();vi.clearAllMocks();});
const invoice={id:9,order_id:3,order_code:'PO-3',supplier_name:'Vendor',inventory_name:'Boys',invoice_number:'INV-9',invoice_date:'2026-12-20',
  status:'approved',subtotal:1000,tax:0,freight:0,freight_tax:0,rounding:0,total:1000,paid:0,credited:0,refunded:0,balance:1000,
  lines:[{id:4,item_name:'Rice',unit:'kg',accepted:10,already_invoiced:0,quantity:10,order_rate:100,invoice_rate:100,tax_rate:0,total:1000}],allocations:[],credits:[]};
it('records a half-invoice payment and displays the resulting balance',async()=>{
  api.get.mockResolvedValue({data:{data:invoice}});
  api.post.mockResolvedValue({data:{data:{id:1}}});
  render(<MemoryRouter><App><FinanceWorkspace page="invoices/detail" id={9} role="admin"/></App></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button',{name:'Record payment'}));
  fireEvent.click(screen.getByRole('button',{name:'50% of invoice'}));
  expect(screen.getByText(/Balance after payment/)).toHaveTextContent('500');
  fireEvent.change(screen.getByLabelText('Payment reference'),{target:{value:'REF-1'}});
  fireEvent.click(screen.getAllByRole('button',{name:'Record payment'}).at(-1));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/procurement/payments',expect.objectContaining({order_id:3,invoice_id:9,amount:500,reference:'REF-1',submission_key:expect.any(String)})));
},30000);
it('supplier invoice access is read-only',async()=>{
  api.get.mockResolvedValue({data:{data:invoice}});
  render(<MemoryRouter><App><FinanceWorkspace page="invoices/detail" id={9} role="supplier"/></App></MemoryRouter>);
  expect(await screen.findByRole('button',{name:'Download PDF'})).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Record payment'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Record credit'})).not.toBeInTheDocument();
});
