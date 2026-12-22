import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import RequestQueue, { filterRequests } from './RequestQueue';

afterEach(cleanup);

it('matches search field-by-field without joining across name and roll number', () => {
  const rows = [
    { id: 1, Student: { userName: 'Ananya Rao', roll_number: '24CS01' } },
    { id: 2, Student: { userName: 'Vikram Dev', roll_number: '24EC99' } },
  ];
  expect(filterRequests(rows, 'Rao 24CS01')).toEqual([]);
  expect(filterRequests(rows, '24EC99')).toEqual([rows[1]]);
  expect(filterRequests(rows, 'ananya')).toEqual([rows[0]]);
});

it('announces pending attention count cleanly', () => {
  render(<RequestQueue title="Leave Requests" count={2} pending={1}><p>List</p></RequestQueue>);
  expect(screen.getByRole('heading', { level: 1, name: 'Leave Requests' })).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('1 request needs your attention');
});

