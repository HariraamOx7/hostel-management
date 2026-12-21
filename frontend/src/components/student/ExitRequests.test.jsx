import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import ExitPreview from './ExitPreview';
import ExitRequests, { RequestFlow } from './ExitRequests';

test('a combined request displays separately labelled hostel and college gate QRs',async ()=>{
  const row={id:1,createdAt:'2026-12-13T13:45:00Z',status:'Pending',tripCode:'HX1.1.hostel',
    gatePassCode:'GX1.1.gate',trip:{depart:'2026-12-20T09:00',returnAt:'2026-12-20T17:00',
      purpose:'Home visit',destination:'Salem'},
    items:['Checkout','Gate pass'].map(name=>({name,status:'Pending',approvers:'Warden'}))};
  const client={load:async()=>({ready:true,requests:[row],studentName:'Arjun'})};
  const {container}=render(<ExitRequests client={client} />);
  await screen.findByText('Show hostel QR');
  expect(screen.getByText('Show college gate pass QR')).toBeInTheDocument();
  expect(container.querySelectorAll('details.exit-rules svg')).toHaveLength(2);
});

test('timeline distinguishes recorded decisions from outstanding reviews in IST',()=>{
  const row={trip:{purpose:'Medical'},createdAt:'2026-12-13T13:45:00Z',status:'Pending',version:1,
    items:['Checkout','Gate pass'].map(name=>({name,status:'Pending',approvers:'Warden'})),
    history:[{action:'Approved',actorName:'Lakshmi',actorRole:'Parent',at:'2026-12-13T14:00:00Z'}]};
  const {container}=render(<RequestFlow row={row} studentName="Arjun"/>);
  expect(screen.getByText('Arjun (you)')).toBeInTheDocument();
  expect(screen.getByText('Lakshmi · Parent')).toBeInTheDocument();
  expect(screen.getByText('Awaiting Warden')).toBeInTheDocument();
  expect(container.querySelectorAll('time')).toHaveLength(2);
  expect(container.querySelector('time')).toHaveTextContent(/7:15/i);
});

test('prototype evaluates a trip, submits one request and cancels it', async () => {
  vi.stubGlobal('matchMedia', () => ({matches:false,addListener(){},removeListener(){}}));
  vi.stubGlobal('ResizeObserver',class {observe(){} unobserve(){} disconnect(){}});
  vi.stubGlobal('confirm',()=>true);
  localStorage.clear();
  const clock=vi.spyOn(Date,'now').mockReturnValue(Date.parse('2099-01-10T02:00:00Z'));
  try {
    render(<ExitPreview/>);
    await screen.findByText('No trips submitted yet');
    const click = async name => {
      const button=screen.getByText(name).closest('button');
      await waitFor(()=>expect(button).toBeEnabled());
      await act(async()=>{fireEvent.click(button);});
    };
    await click('Request to leave hostel');
    expect(screen.getByRole('radio',{name:'Checkout only',exact:true})).toBeChecked();
    for(const [label,value] of Object.entries({'Departure time':'09:00','Expected return':'2099-01-14T10:00',
      'Purpose':'Home visit','Destination':'Salem','Reason':'Visit family','Contact number':'9876543210'})){
      fireEvent.change(screen.getByLabelText(new RegExp('^'+label)),{target:{value}});
    }
    await click('Continue');
    await screen.findByText('Checkout');
    expect(screen.getByRole('region',{name:'Applications for this trip'})).not.toHaveTextContent('Gate pass');
    await click('Back');
    fireEvent.click(screen.getByRole('radio',{name:'Checkout + Gate pass',exact:true}));
    await click('Continue');
    const include=screen.getByRole('checkbox',{name:'Include Mess reduction'});
    fireEvent.click(include);
    expect(include).toBeChecked();
    await screen.findByText(/Estimated absence/);
    const included=screen.getByRole('region',{name:/Applications for this trip/});
    expect(included).toHaveTextContent('Checkout');
    expect(included).toHaveTextContent('Gate pass');
    expect(included).toHaveTextContent('Approval by Tutor → Warden');
    expect(included).not.toHaveTextContent('Leave letter');
    expect(included).toHaveTextContent('Mess reduction');
    for (const value of ['Salem','9876543210','Home visit','Visit family']) {
      expect(screen.getByText(value,{selector:'dd'})).toBeVisible();
    }
    await click('Submit request');
    const record=(await screen.findByText('Salem',{selector:'summary strong'})).closest('summary');
    expect(record).toHaveTextContent('1 · Home visit');
    expect(record).toHaveTextContent('Departure');
    expect(record).toHaveTextContent('Expected return');
    expect(record).toHaveTextContent('Pending');
    fireEvent.click(record);
    expect(screen.getByText('9876543210',{selector:'dd'})).toBeVisible();
    await click('Cancel request');
    await waitFor(()=>expect(record).toHaveTextContent('Cancelled'));
  } finally {clock.mockRestore();localStorage.clear();vi.unstubAllGlobals();}
},20000);
