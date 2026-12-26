import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, LoaderCircle, Mic, Square, Volume2 } from 'lucide-react';
import { api } from '../api.js';
import { apiRoot, clock } from '../config.js';
import { useDictation, useReader } from '../hooks/useSpeech.js';

const STARTERS = [
  'Who is the top scorer?',
  'What is the current partnership?',
  'What happened in the last over?',
  'Which bowler has the best economy?',
];

export function Ask({ session, requireAuth, onExpired, available }) {
  const [question, setQuestion] = useState(''),
    [thread, setThread] = useState([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const context = useRef(null),
    end = useRef(null),
    nextId = useRef(1);
  const voice = useDictation(setQuestion, setError);
  const reader = useReader();
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [thread.length, busy]);

  const ask = async (text) => {
    const asked = text.trim();
    if (busy || asked.length < 3) return;
    if (!session) return requireAuth('Create an account to ask about the match.');
    setBusy(true);
    setError('');
    setQuestion(asked);
    try {
      const reply = await api(`${apiRoot}/ask`, {
        token: session.token,
        timeoutMs: 15000,
        body: { question: asked, context: context.current },
      });
      if (reply.plan) context.current = reply.plan; // lets "what about Head?" work
      setThread((t) =>
        [...t, { ...reply, id: nextId.current++, asked, at: Date.now() }].slice(-20),
      );
      setQuestion('');
    } catch (failure) {
      if (failure.status === 401) return onExpired();
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };
  const suggestions = thread.at(-1)?.suggestions || STARTERS;

  return (
    <section tabIndex={-1} className="ask panel" id="ask-match" aria-label="Ask the match">
      <div className="ask-thread" role="log" aria-label="Questions and answers" tabIndex={0}>
        {!thread.length && (
          <p className="ask-intro">
            Ask about any score, player, over or innings. Every number comes from the recorded
            balls, and if the scorebook does not have it, you will be told so.
          </p>
        )}
        {thread.map((entry) => (
          <article key={entry.id}>
            <p className="asked">{entry.asked}</p>
            <div className={`answer${entry.refused ? ' refused' : ''}`}>
              <p>{entry.answer}</p>
              <p className="source">
                {entry.refused
                  ? 'Not in the scorebook'
                  : `From the scorebook, as of ball ${entry.asOfSeq} at ${clock(entry.at)}`}
                {reader.supported && (
                  <button
                    className="read-aloud"
                    aria-pressed={reader.reading === entry.id}
                    onClick={() => reader.toggle(entry.id, entry.answer)}
                  >
                    {reader.reading === entry.id ? <Square size={14} /> : <Volume2 size={15} />}
                    {reader.reading === entry.id ? 'Stop' : 'Read aloud'}
                  </button>
                )}
              </p>
            </div>
          </article>
        ))}
        {busy && (
          <p className="checking" role="status">
            <LoaderCircle size={16} className="spin" aria-hidden="true" /> Checking the scorebook
          </p>
        )}
        <div ref={end} />
      </div>
      <div className="suggestions" role="group" aria-label="Suggested questions">
        {suggestions.map((q) => (
          <button key={q} disabled={busy || !available} onClick={() => ask(q)}>
            {q}
          </button>
        ))}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
      >
        <label className="sr-only" htmlFor="ask-question">
          Your match question
        </label>
        <input
          id="ask-question"
          maxLength={300}
          autoComplete="off"
          enterKeyHint="send"
          placeholder={voice.listening ? 'Listening…' : 'Ask about the match'}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
        {voice.supported && (
          <button
            type="button"
            onClick={() => {
              setError('');
              voice.toggle();
            }}
            className={`icon-plain${voice.listening ? ' listening' : ''}`}
            aria-label={voice.listening ? 'Stop listening' : 'Ask by voice'}
            aria-pressed={voice.listening}
          >
            {voice.listening ? <Square size={16} /> : <Mic size={18} />}
          </button>
        )}
        <button
          type="submit"
          className="icon-submit"
          disabled={busy || !available || question.trim().length < 3}
          aria-label="Ask question"
        >
          <ArrowUp size={18} />
        </button>
      </form>
      <p className="composer-help">
        <span role="status">
          {voice.listening
            ? 'Listening. Check the text before you send it.'
            : available
              ? 'Answers use recorded match data only.'
              : 'Answers are available once you are back online.'}
        </span>
      </p>
    </section>
  );
}
