import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import DataTable from './DataTable';
import Metric from './Metric';
import Timeline from './Timeline';

it('keeps loading, filtered empty and non-sortable actions distinct', () => {
  const reset = vi.fn(), onSort = vi.fn();
  const props = { label: 'Residents', columns: [{key:'name',label:'Name'}, {key:'action',label:'Action',sortable:false}], onSort };
  const { rerender } = render(<DataTable {...props} loading rows={null} />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading Residents');
  rerender(<DataTable {...props} rows={[]} emptyAction={<button onClick={reset}>Reset</button>} />);
  fireEvent.click(screen.getByText('Reset'));
  expect(reset).toHaveBeenCalledOnce();
  rerender(<DataTable {...props} rows={[{id:0,name:'Test'}]} sort={{key:'name',direction:'ascending'}} />);
  expect(screen.getByRole('columnheader',{name:'Name'})).toHaveAttribute('aria-sort','ascending');
  expect(screen.queryByRole('button',{name:'Action'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Name'}));
  expect(onSort).toHaveBeenCalledWith('name');
});

it('never presents missing metrics as all clear or interactive', () => {
  const {rerender} = render(<Metric title="Due" value={0} tone="clear" />);
  expect(screen.getByText('0')).toBeVisible();
  rerender(<Metric title="Due" value={0} unavailable="Unavailable" tone="clear" trend="Rising" onClick={vi.fn()} />);
  expect(screen.getByText('Unavailable')).toBeVisible();
  expect(screen.queryByText(/All clear|Rising/)).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});

it('preserves repeated events and handles missing and malformed dates', () => {
  render(<Timeline steps={['invalid',null,'2026-01-01T20:00:00Z'].map((at,id)=>({id,label:'Exit',at,fallback:'Not recorded'}))} />);
  expect(screen.getAllByText('Exit')).toHaveLength(3);
  expect(screen.getAllByText('Not recorded')).toHaveLength(2);
  expect(screen.getByText(/2 Jan 2026/)).toBeVisible();
});
