import React from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { message } from 'antd';
import { ROLE_LABELS } from '../../../../shared/permissions.js';
import { adminAPI, authAPI } from '../../services/api';
import ChangePasswordPanel from './ChangePasswordPanel';
import CreateUser from './CreateUser';

vi.setConfig({ testTimeout: 60000 });
configure({ asyncUtilTimeout: 10000 });

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock('../../services/api', () => ({
  adminAPI: { getUsers: vi.fn(), getRoles: vi.fn(), getHostels: vi.fn(), changeUserPassword: vi.fn() },
  authAPI: { changePassword: vi.fn() },
}));

const NEW = 'new-example-password';
const account = (roleName, extra) => ({ userId: 5, userName: 'Taylor Lee', role: { roleId: 2, roleName }, ...extra });
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
const open = (props = {}) => {
  const onClose = vi.fn();
  render(<ChangePasswordPanel account={account('Warden')} isSelf={false} onClose={onClose} {...props} />);
  return onClose;
};

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});
beforeEach(() => { vi.resetAllMocks(); adminAPI.changeUserPassword.mockResolvedValue({ data: {} }); authAPI.changePassword.mockResolvedValue({ data: {} }); });
afterEach(() => { cleanup(); message.destroy(); });
afterAll(() => vi.unstubAllGlobals());

describe.each(Object.values(ROLE_LABELS))('%s', roleName => {
  it('sends the new password twice and closes', async () => {
    const onClose = open({ account: account(roleName, { userName: `Taylor ${roleName}`, roll_number: 'R-100' }) });
    expect(screen.getByText(`Taylor ${roleName}`)).toBeInTheDocument();
    expect(screen.getByText(roleName)).toBeInTheDocument();
    const setsOwn = ['Student', 'Supplier'].includes(roleName);
    expect(Boolean(screen.queryByText(/must set their own password/))).toBe(setsOwn);
    type('New password', NEW); type('Enter the new password again', NEW); submit();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(adminAPI.changeUserPassword).toHaveBeenCalledWith(5, { newPassword: NEW, confirmPassword: NEW });
    expect(await screen.findByText(`Password changed for Taylor ${roleName}`)).toBeInTheDocument();
  });
});

it('refuses short, long and mismatched passwords beside the field', async () => {
  open();
  submit();
  expect(await screen.findByText('Enter a new password')).toBeInTheDocument();
  type('New password', 'short'); submit();
  expect(await screen.findByText('Use at least 8 characters')).toBeInTheDocument();
  type('New password', 'é'.repeat(40)); submit();
  expect(await screen.findByText(/too long/)).toBeInTheDocument();
  type('New password', NEW); type('Enter the new password again', 'different-password'); submit();
  expect(await screen.findByText('The passwords do not match')).toBeInTheDocument();
  expect(adminAPI.changeUserPassword).not.toHaveBeenCalled();
});

it('shows and hides what was typed', () => {
  open();
  const field = screen.getByLabelText('New password');
  expect(field).toHaveAttribute('type', 'password');
  const toggle = screen.getByRole('checkbox', { name: 'Show password' });
  fireEvent.click(toggle);
  expect(field).toHaveAttribute('type', 'text');
  expect(screen.getByLabelText('Enter the new password again')).toHaveAttribute('type', 'text');
  fireEvent.click(toggle);
  expect(field).toHaveAttribute('type', 'password');
});

it('keeps the entries and explains a server refusal, then allows a retry', async () => {
  adminAPI.changeUserPassword.mockRejectedValueOnce(new Error('API Error: Choose a password different from the current password.'));
  const onClose = open();
  type('New password', NEW); type('Enter the new password again', NEW); submit();
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose a password different from the current password.');
  expect(screen.getByRole('alert')).not.toHaveTextContent('API Error');
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByLabelText('New password')).toHaveValue(NEW);
  submit();
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it('asks for the current password when admins change their own', async () => {
  const onClose = open({ isSelf: true });
  type('New password', NEW); type('Enter the new password again', NEW); submit();
  expect(await screen.findByText('Enter your current password')).toBeInTheDocument();
  type('Current password', 'old-example-password'); submit();
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(authAPI.changePassword).toHaveBeenCalledWith({ oldPassword: 'old-example-password', newPassword: NEW, confirmPassword: NEW });
  expect(adminAPI.changeUserPassword).not.toHaveBeenCalled();
});

it('explains that a parent with mobile sign-in has no password', () => {
  open({ account: account('Parent', { phone_sign_in: true }) });
  expect(screen.getByText('This parent has no password')).toBeInTheDocument();
  expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
});

it('opens from the Edit panel for every role and keeps unsaved edits', async () => {
  const users = Object.values(ROLE_LABELS).map((roleName, index) => ({ userId: index + 1, userName: `${roleName} user`, userMail: 'a@example.test', roleId: index + 1, role: { roleId: index + 1, roleName } }));
  adminAPI.getRoles.mockResolvedValue({ data: { data: [] } });
  adminAPI.getHostels.mockResolvedValue({ data: { data: [] } });
  for (const user of users) {
    adminAPI.getUsers.mockResolvedValue({ data: { data: [user] } });
    const view = render(<CreateUser />);
    const edit = await screen.findByLabelText(`Edit ${user.userName}`);
    await waitFor(() => expect(edit).toBeEnabled());
    expect(screen.queryByText('Change password')).not.toBeInTheDocument();
    fireEvent.click(edit);
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'Unsaved name' } });
    fireEvent.click(screen.getByText('Change password'));
    expect(await screen.findByLabelText('New password')).toBeInTheDocument();
    expect(Boolean(screen.queryByLabelText('Current password'))).toBe(user.userId === 1);
    expect(screen.getByLabelText('Username')).toHaveValue('Unsaved name');
    view.unmount();
  }
});
