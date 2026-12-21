import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Lock, User, ArrowRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authAPI } from '../../services/api';
import ForgotPassword from './ForgotPassword';
import { signInRequestMessage } from '../../../../shared/signInMessages.js';
import './Login.css';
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

  return (
    <div
      className="min-h-screen flex flex-col bg-cover bg-center bg-no-repeat" 
      style={{ 
        backgroundImage: `url(${necImage})`, 
      }}
    >
      {/* Top Header */}
      <header className="bg-gradient-to-r from-blue-600 to-blue-800 text-white p-4 flex items-center justify-between shadow-lg">
        <div className="flex items-center space-x-4 animate-fadeInLeft">
          <img 
            src={necLogo} 
            alt="National Engineering College"
            className="h-12 w-auto hover:scale-110 transition-transform duration-300"
          />
          <div>
            <h1 className="text-lg font-bold leading-tight">National Engineering College</h1>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="max-w-md w-full bg-white bg-opacity-90 backdrop-blur-md rounded-surface shadow-2xl p-5 sm:p-8 animate-slideUp border border-white/30">
          {/* College Logo */}
          <div className="text-center mb-4">
            <div className="inline-block">
              <img 
                src={necLogo} 
                alt="NEC"
                className="mx-auto h-16 sm:h-24 w-auto mb-4 hover:scale-110 transition-transform duration-300"
              />
            </div>
          </div>

          {/* Sign In Title */}
          <div className="text-center mb-6">
            <h2 className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-blue-800 bg-clip-text text-transparent">
              {setup ? 'Set your password' : 'Supplier Sign In'}
            </h2>
            <p className="text-gray-600 text-sm mt-2">{setup ? 'Choose your own password to continue.' : 'Procurement portal for approved suppliers'}</p>
          </div>

          {error && (
            <div role="alert" className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded-control animate-shake flex items-center gap-2">
              <span className="text-xl">❌</span>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {!setup && <>
            <div className="relative group">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <User className="h-5 w-5 text-blue-500 group-focus-within:text-blue-700 transition-colors" />
              </div>
              <input id="email" name="email" type="text" autoComplete="username" aria-label="Email address" required value={credentials.email}
                onChange={change} className="block w-full pl-10 pr-3 py-2.5 border-2 border-gray-300 rounded-control placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-300 hover:border-blue-300 group-focus-within:shadow-lg group-focus-within:shadow-blue-200" placeholder="Email address" />
            </div>
            <div className="relative group">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Lock className="h-5 w-5 text-blue-500 group-focus-within:text-blue-700 transition-colors" />
              </div>
              <input id="password" name="password" type="password" autoComplete="current-password" aria-label="Password" required value={credentials.password}
                onChange={change} className="block w-full pl-10 pr-3 py-2.5 border-2 border-gray-300 rounded-control placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-300 hover:border-blue-300 group-focus-within:shadow-lg group-focus-within:shadow-blue-200" placeholder="Password" />
            </div>
            <p className="text-sm text-gray-600">First sign-in? Use the default password the college gave you.</p>
            </>}
            {setup && <>
            <div className="relative group">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Lock className="h-5 w-5 text-blue-500 group-focus-within:text-blue-700 transition-colors" />
              </div>
              <input id="newPassword" name="newPassword" type="password" autoComplete="new-password" aria-label="New password" required value={fresh.password}
                onChange={event => setFresh({ ...fresh, password: event.target.value })} className="block w-full pl-10 pr-3 py-2.5 border-2 border-gray-300 rounded-control placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-300 hover:border-blue-300 group-focus-within:shadow-lg group-focus-within:shadow-blue-200" placeholder="New password (at least 8 characters)" />
            </div>
            <div className="relative group">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Lock className="h-5 w-5 text-blue-500 group-focus-within:text-blue-700 transition-colors" />
              </div>
              <input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" aria-label="Confirm new password" required value={fresh.confirm}
                onChange={event => setFresh({ ...fresh, confirm: event.target.value })} className="block w-full pl-10 pr-3 py-2.5 border-2 border-gray-300 rounded-control placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-300 hover:border-blue-300 group-focus-within:shadow-lg group-focus-within:shadow-blue-200" placeholder="Confirm new password" />
            </div>
            </>}

            <button
              type="submit"
              disabled={loading}
              className="group relative w-full h-12 overflow-hidden rounded-control font-semibold text-white transition-all duration-300 mt-6"
            >
              {/* Animated Background */}
              <div className="absolute inset-0 bg-gradient-to-r from-blue-600 to-blue-800 transition-all duration-300 group-hover:shadow-xl group-hover:shadow-blue-500/50"></div>
              
              {/* Shine Effect */}
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300 bg-gradient-to-r from-transparent via-white to-transparent transform -skew-x-12 animate-shimmer"></div>
              
              {/* Content */}
              <div className="relative flex items-center justify-center gap-2 h-full">
                {loading ? (
                  <>
                    <div className="animate-spin">⏳</div>
                    <span>{busyLabel}</span>
                  </>
                ) : (
                  <>
                    <span>{label}</span>
                    <ArrowRight className="h-5 w-5 group-hover:translate-x-1 transition-transform duration-300" />
                  </>
                )}
              </div>
            </button>
          </form>

          <div className="mt-4 text-center">
            <a href="#" onClick={event => { event.preventDefault(); setForgotPasswordOpen(true); }}
              className="text-sm text-blue-600 hover:text-blue-800 hover:underline transition-colors duration-300 font-medium">
              Forgot password?
            </a>
          </div>
          
        </div>
      </main>
      {forgotPasswordOpen && <ForgotPassword onClose={() => setForgotPasswordOpen(false)} />}
    </div>
  );
}
