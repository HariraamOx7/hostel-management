import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Lock, User } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authAPI } from '../../services/api';
import ForgotPassword from './ForgotPassword';
import './Login.css';
import { signInRequestMessage } from '../../../../shared/signInMessages.js';
import necLogo from '/nec-logo.png';
import necImage from '/nec_image.jpg';

// Supplier accounts sign in here and nowhere else. The server enforces this; the page only changes how it looks.
export default function SupplierLogin() {
  const { user, supplierLogin, completeLogin } = useAuth();
  const navigate = useNavigate();
  const [credentials, setCredentials] = useState({ email: '', password: '' });
  const [setup, setSetup] = useState('');
  const [fresh, setFresh] = useState({ password: '', confirm: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  if (user) return <Navigate to="/dashboard" replace />;

  const handleSubmit = async event => {
    event.preventDefault();
    setLoading(true); setError('');
    if (setup) {
      try {
        const { data } = await authAPI.completeSupplierSetup({ activationToken: setup, newPassword: fresh.password, confirmPassword: fresh.confirm });
        completeLogin(data.token, data.user);
        navigate('/dashboard', { replace: true });
      } catch (failure) {
        setError(signInRequestMessage(failure, 'Unable to set your password. Try again.'));
        if (failure.response?.status === 401) setSetup('');
      } finally { setLoading(false); }
      return;
    }
    const result = await supplierLogin(credentials);
    setLoading(false);
    if (result.activationToken) { setSetup(result.activationToken); setCredentials(current => ({ ...current, password: '' })); }
    else if (result.success) navigate('/dashboard', { replace: true });
    else setError(result.message);
  };
  const change = event => { setCredentials({ ...credentials, [event.target.name]: event.target.value }); if (error) setError(''); };
  const label = setup ? 'Save and sign in' : 'Sign In';
  const busyLabel = setup ? 'Saving...' : 'Signing In...';

  const field = (id, text, props, Icon) => <div>
    <label htmlFor={id} className="mb-1 block text-sm font-medium text-gray-700">{text}</label>
    <div className="relative">
      <Icon aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" />
      <input id={id} name={id} required {...props} className="block w-full rounded-control border border-gray-300 py-2.5 pl-10 pr-3 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500" />
    </div>
  </div>;

  return (
    <div className="min-h-screen flex flex-col bg-cover bg-center bg-no-repeat" style={{ backgroundImage: `url(${necImage})` }}>
      <header className="bg-blue-700 text-white p-4 flex items-center gap-4">
        <img src={necLogo} alt="" className="h-12 w-auto" />
        <p className="text-lg font-bold leading-tight">National Engineering College</p>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md rounded-surface border border-gray-200 bg-white p-6 shadow-xl sm:p-8">
          <h1 className="text-2xl font-bold text-gray-900">{setup ? 'Set your password' : 'Supplier Sign In'}</h1>
          <p className="mb-6 mt-1 text-sm text-gray-600">{setup ? 'Choose your own password to continue.' : 'For suppliers approved by the college: quotations, orders and payments.'}</p>

          {error && <div role="alert" className="mb-4 rounded-control border border-red-300 bg-red-50 p-3 text-red-700">{error}</div>}

          <form onSubmit={handleSubmit} className="space-y-4">
            {!setup && <>
              {field('email', 'Username or email', { type: 'text', autoComplete: 'username', value: credentials.email, onChange: change }, User)}
              {field('password', 'Password', { type: 'password', autoComplete: 'current-password', value: credentials.password, onChange: change }, Lock)}
              <p className="text-sm text-gray-600">First sign-in? Use the temporary password the college gave you.</p>
            </>}
            {setup && <>
              {field('newPassword', 'New password', { type: 'password', autoComplete: 'new-password', value: fresh.password, minLength: 8, onChange: event => setFresh({ ...fresh, password: event.target.value }) }, Lock)}
              {field('confirmPassword', 'Confirm new password', { type: 'password', autoComplete: 'new-password', value: fresh.confirm, onChange: event => setFresh({ ...fresh, confirm: event.target.value }) }, Lock)}
              <p className="text-sm text-gray-600">Use at least 8 characters.</p>
            </>}
            <button type="submit" disabled={loading} className="h-12 w-full rounded-control bg-blue-600 font-semibold text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-60">
              {loading ? busyLabel : label}
            </button>
          </form>

          {!setup && <div className="mt-4 text-center">
            <button type="button" onClick={() => setForgotPasswordOpen(true)} className="text-sm font-medium text-blue-700 underline-offset-2 hover:underline">Forgot password?</button>
          </div>}
        </div>
      </main>
      {forgotPasswordOpen && <ForgotPassword onClose={() => setForgotPasswordOpen(false)} />}
    </div>
  );
}
