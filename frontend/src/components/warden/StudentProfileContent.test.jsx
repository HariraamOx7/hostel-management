import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { wardenAPI } from '../../services/api';
import StudentProfileContent from './StudentProfileContent';

vi.mock('../../services/api', () => ({
  wardenAPI: {
    getStudentProfileRecords: vi.fn(),
    updateGuardianLoginOverride: vi.fn(),
  },
}));
vi.mock('./StudentAttendanceChart', () => ({
  default: () => <div>Attendance Chart</div>,
  StudentAttendanceSummary: () => null,
  useStudentAttendance: () => ({ data: null, loading: false, error: null }),
}));

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it('clears prior student details and renders IST dates consistently across UTC midnight', async () => {
  wardenAPI.getStudentProfileRecords
    .mockResolvedValueOnce({
      data: {
        data: {
          student: { userId: 's1', userName: 'Asha', roll_number: '24CS01' },
          outpasses: [{ id: 1, purpose: 'Home visit', destination: 'Madurai', from_date: '2026-10-01', to_date: '2026-10-02', exit_time: '2026-10-01T19:30:00Z' }],
        },
      },
    })
    .mockImplementationOnce(() => new Promise(() => {}));

  const { rerender } = render(<StudentProfileContent student={{ userId: 's1', userName: 'Asha', roll_number: '24CS01' }} />);
  const summary = await screen.findByText('Recent gate passes');
  summary.click();
  expect(await screen.findByText(/Home visit/)).toBeVisible();
  expect(screen.getByText(/Exited 02 Oct, 1:00 AM/)).toBeVisible();

  rerender(<StudentProfileContent student={{ userId: 's2', userName: 'Bala', roll_number: '24CS02' }} />);
  await waitFor(() => expect(screen.queryByText(/Home visit/)).toBeNull());
});
