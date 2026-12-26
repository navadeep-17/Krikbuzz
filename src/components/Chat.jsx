import { api } from '../api.js';

import React, { useState, useEffect, useRef } from 'react';

import { ArrowUpRight, Send, MessageCircle, ShieldCheck, LoaderCircle } from 'lucide-react';

import { apiRoot } from '../config.js';
import { ResourceNotice } from './ResourceNotice.jsx';
export function Chat({ messages, session, requireAuth, historyError, retry, onPosted }) {
  const [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const scroll = useRef(null);
  const nearBottom = useRef(true);
  useEffect(() => {
    if (nearBottom.current && scroll.current)
      scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [messages]);
  const send = async (e) => {
    e.preventDefault();
    if (!session) {
      requireAuth();
      return;
    }
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const { message } = await api(`${apiRoot}/chat`, { token: session.token, body: { text } });
      onPosted?.(message);
      setText('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section tabIndex={-1} className="chat panel" id="fan-chat">
      <div className="chat-heading">
        <div>
          <MessageCircle size={19} />
          <h2>The stands</h2>
        </div>
        <span className="chat-live">
          <span className="tiny-dot" /> FAN CHAT
        </span>
      </div>
      <p className="chat-subtitle">Different jerseys. Same love for the game.</p>
      {historyError && <ResourceNotice error={historyError} retry={retry} />}
      <div
        className="chat-scroll"
        ref={scroll}
        onScroll={(e) => {
          const el = e.currentTarget;
          nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
        role="log"
        aria-label="Fan messages"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messages.length ? (
          messages.map((m) => (
            <div
              className={`chat-message ${m.userId === session?.user.id ? 'own' : ''}`}
              key={m.id}
            >
              <span className={`chat-avatar hue-${m.name.charCodeAt(0) % 4}`}>
                {m.name.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <div className="chat-message-top">
                  <strong>{m.name}</strong>
                  <time dateTime={new Date(Number(m.createdAt)).toISOString()}>
                    {new Date(Number(m.createdAt)).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <p>{m.text}</p>
              </div>
            </div>
          ))
        ) : (
          <div className="chat-empty">
            <div className="empty-chat-art">
              <MessageCircle size={28} />
              <span>🏏</span>
            </div>
            <h3>Every match needs a crowd.</h3>
            <p>
              Be the first voice in the stands.
              <br />A good “What a shot!” goes a long way.
            </p>
            <span className="welcome-chip">The chat is open. Set the tone.</span>
          </div>
        )}
      </div>
      {error && (
        <p className="form-error chat-error" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={send} className="chat-form">
        <label className="sr-only" htmlFor="chat-text">
          Your chat message
        </label>
        <input
          id="chat-text"
          placeholder={session ? 'Got something to cheer about?' : 'Join the conversation…'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={280}
        />
        <button
          className="send-button"
          type="submit"
          aria-label={session ? 'Send message' : 'Sign in to chat'}
          disabled={busy || (!!session && !text.trim())}
        >
          {busy ? <LoaderCircle size={16} className="spin" /> : <Send size={16} />}
        </button>
      </form>
      <div className="chat-bottom">
        <ShieldCheck size={12} />
        <span>AI moderated. Cricket banter welcome.</span>
      </div>
      {!session && (
        <button className="chat-signin" onClick={requireAuth}>
          Find your voice.{' '}
          <strong>
            Sign in to chat <ArrowUpRight size={12} />
          </strong>
        </button>
      )}
    </section>
  );
}
