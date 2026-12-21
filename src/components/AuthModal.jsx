import { api } from '../api.js';

import React, { useState, useEffect, useRef } from 'react';

import { ArrowRight, X, LoaderCircle } from 'lucide-react';

export function AuthModal({ mode, setMode, close, onSuccess }) {
  const dialog = useRef(null),
    [name, setName] = useState(''),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      onSuccess(await api(`/api/auth/${mode}`, { body: { name, email, password } }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className="auth-modal"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
      aria-labelledby="auth-title"
    >
      <button className="modal-close icon-button" onClick={close} aria-label="Close sign-in dialog">
        <X size={20} />
      </button>
      <span className="auth-icon">🏏</span>
      <div className="eyebrow">YOUR SEAT IN THE STANDS</div>
      <h2 id="auth-title">
        {mode === 'signup' ? 'The game’s better with you.' : 'Welcome back, cricket fan.'}
      </h2>
      <p>Make your calls. Find your crowd. Stay in the game.</p>
      <form onSubmit={submit}>
        {mode === 'signup' && (
          <label>
            Your name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
              minLength={2}
              maxLength={40}
              placeholder="What should we call you?"
              autoFocus
            />
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            placeholder="you@example.com"
            autoFocus={mode === 'login'}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            required
            minLength={8}
            maxLength={128}
            placeholder="At least 8 characters"
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-dark" type="submit" disabled={busy}>
          {busy ? <LoaderCircle size={16} className="spin" /> : null}
          {mode === 'signup' ? 'Create my account' : 'Sign in'}
          <ArrowRight size={16} />
        </button>
      </form>
      <div className="auth-switch">
        {mode === 'signup' ? 'Already in the stands?' : 'New to Krikbuzz?'}{' '}
        <button
          onClick={() => {
            setMode(mode === 'signup' ? 'login' : 'signup');
            setError('');
          }}
        >
          {mode === 'signup' ? 'Sign in' : 'Create an account'}
        </button>
      </div>
    </dialog>
  );
}
