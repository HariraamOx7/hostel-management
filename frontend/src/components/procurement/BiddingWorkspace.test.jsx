import React from 'react';
import { App } from 'antd';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import BiddingWorkspace from './BiddingWorkspace';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() } }));
vi.mock('../../context/PermissionContext', async importOriginal => ({ ...await importOriginal(),  usePermissions: () => ({ can: () => true }) }));
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('shows assigned destinations and requires review before submitting a supplier quote', async () => {
  const round = { id: 1, code:'ROUND-1', status:'published', closes_at:new Date(Date.now()+3600000).toISOString(),
    publication_version:1, lines:[{id:2,item_name:'Sunflower oil',unit:'L',quantity:23,allocations:[{inventory_name:'Boys',quantity:15},{inventory_name:'Girls',quantity:8}]}],quotes:[] };
  api.get.mockResolvedValue({data:{data:round}});
  api.post.mockResolvedValue({data:{success:true,data:{id:1}}});
  render(<MemoryRouter><App><BiddingWorkspace page="opportunities/detail" id={1} role="supplier"/></App></MemoryRouter>);
  await screen.findByText('Sunflower oil');
  expect(screen.getByText('2 destinations')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Review'})).toBeDisabled();
  fireEvent.click(screen.getByText('Can supply'));
  fireEvent.change(screen.getByRole('spinbutton',{name:/Rate/}),{target:{value:'50'}});
  fireEvent.change(screen.getByRole('spinbutton',{name:/Delivery days/}),{target:{value:'2'}});
  fireEvent.click(screen.getByRole('button',{name:'Review'}));
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Submit quotation'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/procurement/rounds/1/quotes',expect.objectContaining({
    publication_version:1,delivery_days:2,submission_key:expect.any(String),
    lines:[expect.objectContaining({round_line_id:2,availability:'available',quantity:23,unit_rate:50})],
  })));
},30000);
