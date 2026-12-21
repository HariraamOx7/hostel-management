import React from 'react';
import {App} from 'antd';
import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {beforeAll,expect,it,vi} from 'vitest';
import api from '../../services/api';
import ProcurementPilotFeedback from './ProcurementPilotFeedback';
vi.mock('../../services/api',()=>({default:{post:vi.fn(),get:vi.fn()}}));
vi.mock('../../context/AuthContext',()=>({useAuth:()=>({user:{id:12,role:'mess'}})}));
beforeAll(()=>{vi.stubGlobal('ResizeObserver',class{observe(){} unobserve(){} disconnect(){}});window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});});
it('reports a problem from the selected purchase order without sending unrelated data',async()=>{
  api.post.mockResolvedValue({data:{data:{id:1}}});
  render(<MemoryRouter initialEntries={['/procurement/orders/77?inventory_id=82']}><App><ProcurementPilotFeedback role="mess" overview={false}/></App></MemoryRouter>);
  fireEvent.click(screen.getByRole('button',{name:'Report a problem'}));
  fireEvent.change(screen.getByRole('textbox',{name:'Describe the issue'}),{target:{value:'Receipt screen issue'}});
  fireEvent.click(screen.getByRole('button',{name:'Submit report'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/procurement/pilot-feedback',{page:'/procurement/orders/77',record_reference:'77',message:'Receipt screen issue'}));
});
