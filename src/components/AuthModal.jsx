import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, LoaderCircle, X } from 'lucide-react';
import { api } from '../api.js';

const validators = {
  name: (v) => (v.trim().length < 2 ? 'Enter a name of at least 2 characters.' : ''),
  email: (v) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? '' : 'Enter an email like you@example.com.',
  password: (v, mode) =>
    v.length >= 8 ? '' : mode === 'signup' ? 'Use at least 8 characters.' : 'Enter your password.',
};

function Field({ id, label, error, hint, children, ...props }) {
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="field-box">
        <input
          id={id}
          aria-invalid={!!error}
          aria-describedby={described || undefined}
          {...props}
        />
        {children}
      </div>
      {error ? (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      ) : (
        hint && (
          <p className="field-hint" id={`${id}-hint`}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function AuthModal({ mode, reason, setMode, close, onSuccess }) {
  const dialog = useRef(null);
  const [values, setValues] = useState({ name: '', email: '', password: '' }),
    [problems, setProblems] = useState({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [visible, setVisible] = useState(false);
  const signup = mode === 'signup';
  useEffect(() => {
    const opener = document.activeElement;
    dialog.current.showModal();
    return () => opener?.focus?.();
  }, []);
  useEffect(() => {
    document.getElementById(signup ? 'auth-name' : 'auth-email')?.focus();
  }, [signup]);
  const bind = (key) => ({
    id: `auth-${key}`,
    value: values[key],
    error: problems[key],
    onChange: (event) => {
      setValues({ ...values, [key]: event.target.value });
      if (problems[key])
        setProblems({ ...problems, [key]: validators[key](event.target.value, mode) });
    },
    onBlur: () =>
      values[key] && setProblems((p) => ({ ...p, [key]: validators[key](values[key], mode) })),
  });
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const found = Object.fromEntries(
      (signup ? ['name', 'email', 'password'] : ['email', 'password'])
        .map((key) => [key, validators[key](values[key], mode)])
        .filter(([, message]) => message),
    );
    setProblems(found);
    const [first] = Object.keys(found);
    if (first) return document.getElementById(`auth-${first}`)?.focus();
    setBusy(true);
    setError('');
    try {
      const { name, email, password } = values;
      onSuccess(
        await api(`/api/auth/${mode}`, {
          body: signup ? { name, email, password } : { email, password },
        }),
        mode,
      );
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className="auth-modal"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onPointerDown={(event) => event.target === dialog.current && close()}
      aria-labelledby="auth-title"
    >
      <div className="auth-body">
        <button className="icon-plain modal-close" onClick={close} aria-label="Close">
          <X size={20} />
        </button>
        <h2 id="auth-title">{signup ? 'Create an account' : 'Sign in'}</h2>
        <p>
          {reason ||
            (signup ? 'You need one to predict, chat and ask.' : 'Pick up where you left off.')}
        </p>
        <form onSubmit={submit} noValidate>
          {signup && (
            <Field
              label="Your name"
              autoComplete="nickname"
              maxLength={40}
              hint="Shown in chat and on the leaderboard."
              {...bind('name')}
            />
          )}
          <Field
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            maxLength={254}
            {...bind('email')}
          />
          <Field
            label="Password"
            type={visible ? 'text' : 'password'}
            autoComplete={signup ? 'new-password' : 'current-password'}
            maxLength={128}
            hint={signup ? 'At least 8 characters.' : undefined}
            {...bind('password')}
          >
            <button
              type="button"
              className="icon-plain"
              aria-label={visible ? 'Hide password' : 'Show password'}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </Field>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button" type="submit" disabled={busy}>
            {busy && <LoaderCircle size={17} className="spin" aria-hidden="true" />}
            {signup ? 'Create my account' : 'Sign in'}
          </button>
        </form>
        <p className="auth-switch">
          {signup ? 'Already have an account?' : 'New here?'}{' '}
          <button
            onClick={() => {
              setMode(signup ? 'login' : 'signup');
              setError('');
              setProblems({});
            }}
          >
            {signup ? 'Sign in instead' : 'Create an account'}
          </button>
        </p>
      </div>
    </dialog>
  );
}
