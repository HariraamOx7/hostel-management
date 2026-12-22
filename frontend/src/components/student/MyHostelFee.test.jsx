import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MyHostelFee from './MyHostelFee';
import { studentAPI } from '../../services/api';

vi.mock('../../services/api', () => ({ studentAPI: { getProfile: vi.fn() } }));

it.each([0,1])('does not infer payment from reminder %i', async flag => {
  studentAPI.getProfile.mockResolvedValueOnce({ data:{ data:{Hostel:{annual_fee_amount:'0',show_fee_reminder:flag}} } });
  render(<MyHostelFee isTabbed />);
  expect(await screen.findByText('Payment status unavailable')).toBeVisible();
  expect(screen.getByText('₹0')).toBeVisible();
  expect(screen.queryByText(/Account Cleared|Payment Pending|Paid Successfully/)).toBeNull();
  expect(screen.getByRole('link',{ name:/IOB Pay/ })).toHaveAttribute('rel','noopener noreferrer');
});

it('retries a missing profile and distinguishes missing fees from zero', async () => {
  studentAPI.getProfile.mockResolvedValueOnce({data:{data:null}}).mockResolvedValueOnce({data:{data:{Hostel:{name:'Hall B'}}}});
  render(<MyHostelFee />);
  fireEvent.click(await screen.findByRole('button',{name:'Retry'}));
  expect(await screen.findByText('Not recorded')).toBeVisible();
  expect(screen.getByText('Hall B')).toBeVisible();
});
