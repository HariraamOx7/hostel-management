import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import StudentNameLink from './StudentNameLink';
import { wardenAPI } from '../../services/api';

const access = vi.hoisted(() => ({ allowed: true }));
vi.mock('../../context/PermissionContext', () => ({ usePermissions: () => ({ can: () => access.allowed }) }));
vi.mock('../../services/api', () => ({ wardenAPI: { getStudents: vi.fn() } }));
vi.mock('./StudentProfileContent', () => ({ default: ({ student }) => <p>Profile of {student.userName}</p> }));

afterEach(() => { cleanup(); access.allowed = true; });

it('opens the matching profile without triggering the clickable row around it', async () => {
  wardenAPI.getStudents.mockResolvedValue({ data: { data: [{ userId: 7, userName: 'Asha' }, { userId: 8, userName: 'Bala' }] } });
  const rowClick = vi.fn();
  render(<div onClick={rowClick}><StudentNameLink studentId={8}>Bala</StudentNameLink></div>);
  fireEvent.click(screen.getByRole('button', { name: 'Bala' }));
  expect(await screen.findByText('Profile of Bala')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close profile' }));
  expect(rowClick).not.toHaveBeenCalled();
});

it('shows plain text to a role without access to resident profiles', () => {
  access.allowed = false;
  render(<StudentNameLink studentId={8}>Bala</StudentNameLink>);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByText('Bala')).toBeTruthy();
});
