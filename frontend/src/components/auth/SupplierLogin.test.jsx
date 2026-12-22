import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import SupplierLogin from './SupplierLogin';
import { authAPI } from '../../services/api';

const auth = { user: null, supplierLogin: vi.fn(), completeLogin: vi.fn() };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../services/api', () => ({ authAPI: { completeSupplierSetup: vi.fn() } }));
vi.mock('./ForgotPassword', () => ({ default: () => null }));
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it('asks the supplier to set a password after the first sign-in with the default password', async () => {
  auth.supplierLogin.mockResolvedValue({ success: true, activationToken: 'token-1' });
  authAPI.completeSupplierSetup.mockResolvedValue({ data: { token: 't', user: { id: 1 } } });
  render(<MemoryRouter><SupplierLogin/></MemoryRouter>);
  fill('Username or email', 'dairy@example.invalid'); fill('Password', 'Default-Pass-1');
  fireEvent.click(screen.getByRole('button', { name: /^Sign In$/ }));
  expect(await screen.findByText('Choose your own password to continue.')).toBeInTheDocument();
  fill('New password', 'S3cure-passphrase'); fill('Confirm new password', 'S3cure-passphrase');
  fireEvent.click(screen.getByRole('button', { name: 'Save and sign in' }));
  await waitFor(() => expect(auth.completeLogin).toHaveBeenCalledWith('t', { id: 1 }));
  expect(authAPI.completeSupplierSetup).toHaveBeenCalledWith({ activationToken: 'token-1', newPassword: 'S3cure-passphrase', confirmPassword: 'S3cure-passphrase' });
});

it('keeps a wrong password message visible', async () => {
  auth.supplierLogin.mockResolvedValue({ success: false, message: 'Incorrect email or password.' });
  render(<MemoryRouter><SupplierLogin/></MemoryRouter>);
  fill('Username or email', 'dairy@example.invalid'); fill('Password', 'nope');
  fireEvent.click(screen.getByRole('button', { name: /^Sign In$/ }));
  expect(await screen.findByText('Incorrect email or password.')).toBeInTheDocument();
});
