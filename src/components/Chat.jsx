import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, LoaderCircle, Send } from 'lucide-react';
import { api } from '../api.js';
import { apiRoot, clock, plural } from '../config.js';
import { Notice, Skeleton } from './Bits.jsx';

const LIMIT = 280,
  GROUP_MS = 120000;
const initials = (name) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => [...part][0]?.toUpperCase())
    .join('');
const tone = (id) => [...String(id)].reduce((n, c) => (n + c.charCodeAt(0)) % 5, 0);

export function Chat({ chat, session, requireAuth, onExpired, connection }) {
  const { messages, error: historyError, loaded, retry, onPosted } = chat;
  const [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [unread, setUnread] = useState(0);
  const scroller = useRef(null),
    input = useRef(null),
    atEnd = useRef(true),
    lastId = useRef(null);
  const newest = messages.at(-1)?.id;
  useLayoutEffect(() => {
    if (!newest || newest === lastId.current) return;
    const known = messages.findIndex((m) => m.id === lastId.current);
    const added = messages.slice(known + 1).filter((m) => m.userId !== session?.user.id);
    lastId.current = newest;
    if (atEnd.current || messages.at(-1).userId === session?.user.id)
      scroller.current.scrollTop = scroller.current.scrollHeight;
    else setUnread((n) => n + added.length);
  }, [newest, messages, session]);
  // A hidden panel has no height. Settle at the newest message when it becomes visible.
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (atEnd.current && scroller.current)
        scroller.current.scrollTop = scroller.current.scrollHeight;
    });
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, []);
  const toEnd = () => {
    scroller.current.scrollTop = scroller.current.scrollHeight;
    setUnread(0);
  };
  const send = async (event) => {
    event.preventDefault();
    if (!session) return requireAuth('Create an account to join the chat.');
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const { message } = await api(`${apiRoot}/chat`, { token: session.token, body: { text } });
      onPosted(message);
      setText('');
    } catch (failure) {
      if (failure.status === 401) return onExpired();
      setError(failure.message); // The draft stays in the box so it can be reworded.
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  };
  const left = LIMIT - text.length;
  return (
    <section tabIndex={-1} className="chat panel" id="fan-chat" aria-label="Fan chat">
      {connection !== 'live' && connection !== 'connecting' && (
        <p className="panel-note" role="status">
          {connection === 'offline'
            ? 'You are offline. Messages will load when you are back.'
            : 'Reconnecting. New messages will catch up.'}
        </p>
      )}
      <div
        className="chat-scroll"
        ref={scroller}
        onScroll={(event) => {
          const el = event.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
          if (atEnd.current && unread) setUnread(0);
        }}
        role="log"
        aria-label="Fan messages"
        tabIndex={0}
      >
        {messages.map((m, i) => {
          const previous = messages[i - 1];
          const grouped =
            previous?.userId === m.userId && m.createdAt - previous.createdAt < GROUP_MS;
          return (
            <div
              className={`message${grouped ? ' grouped' : ''}${m.userId === session?.user.id ? ' own' : ''}`}
              key={m.id}
            >
              {!grouped && (
                <p className="message-by">
                  <span className={`initials tone-${tone(m.userId)}`} aria-hidden="true">
                    {initials(m.name)}
                  </span>
                  <strong>{m.name}</strong>
                  <time dateTime={new Date(m.createdAt).toISOString()}>{clock(m.createdAt)}</time>
                </p>
              )}
              <p className="message-text">{m.text}</p>
            </div>
          );
        })}
        {!messages.length &&
          (historyError ? (
            <Notice error={historyError} retry={retry} />
          ) : loaded ? (
            <div className="empty">
              <h3>No messages yet</h3>
              <p>Say what you made of that last ball.</p>
            </div>
          ) : (
            <Skeleton rows={5} label="Loading chat" />
          ))}
      </div>
      {unread > 0 && (
        <button className="new-messages" onClick={toEnd}>
          <ArrowDown size={15} aria-hidden="true" /> {plural(unread, 'new message')}
        </button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={send} className="composer">
        <label className="sr-only" htmlFor="chat-text">
          Your chat message
        </label>
        <input
          id="chat-text"
          ref={input}
          placeholder={session ? 'Write a message' : 'Sign in to join the chat'}
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={LIMIT}
          autoComplete="off"
          enterKeyHint="send"
          aria-describedby="chat-help"
        />
        <button
          className="icon-submit"
          type="submit"
          aria-label={session ? 'Send message' : 'Sign in to chat'}
          disabled={busy || (!!session && !text.trim())}
        >
          {busy ? <LoaderCircle size={18} className="spin" /> : <Send size={18} />}
        </button>
      </form>
      <p className="composer-help" id="chat-help">
        <span>Checked before posting. Five messages per 10 seconds.</span>
        {left <= 80 && (
          <span className={left <= 20 ? 'low' : ''} role="status">
            {left} left
          </span>
        )}
      </p>
    </section>
  );
}
