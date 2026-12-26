import { api } from '../api.js';

import React, { useState } from 'react';

import { ArrowUpRight, ArrowRight, Sparkles, ShieldCheck, Mic, LoaderCircle } from 'lucide-react';

import { apiRoot } from '../config.js';
export function Ask({ session, requireAuth, enabled }) {
  const [question, setQuestion] = useState(''),
    [answer, setAnswer] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const ask = async (q) => {
    if (busy) return;
    if (!session) {
      requireAuth();
      return;
    }
    if (q.trim().length < 3) return;
    setQuestion(q);
    setBusy(true);
    setError('');
    try {
      const d = await api(`${apiRoot}/ask`, { token: session.token, body: { question: q } });
      setAnswer(d);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const speech = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      setError('Voice input is not supported in this browser. Type your question below.');
      return;
    }
    const r = new Recognition();
    r.lang = 'en-IN';
    r.onresult = (e) => {
      setQuestion(e.results[0][0].transcript);
    };
    r.onerror = () => setError('Could not hear you. Try typing your question.');
    r.start();
  };
  return (
    <section tabIndex={-1} className="ask panel" id="ask-match">
      <div className="card-title">
        <span className="icon-tile purple">
          <Sparkles size={18} />
        </span>
        <h3>Ask the match</h3>
        <span className="ai-badge">{enabled ? 'AI' : 'DATA'}</span>
      </div>
      <h2>
        A little insight.
        <br />A lot more cricket.
      </h2>
      <p>Your questions. Answers from the scorebook.</p>
      <div className="ask-suggestions">
        {['Who is the top scorer?', 'What’s the current run rate?'].map((q) => (
          <button key={q} disabled={busy} onClick={() => ask(q)}>
            {q}
            <ArrowUpRight size={13} />
          </button>
        ))}
      </div>
      {answer && (
        <div className="ask-answer" role="status">
          <span>
            <Sparkles size={12} /> FROM THE SCOREBOOK
          </span>
          <p>{answer.answer}</p>
          <small>
            As of ball #{answer.asOfSeq} · Innings {answer.innings}
          </small>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label className="sr-only" htmlFor="ask-question">
          Your match question
        </label>
        <input
          id="ask-question"
          maxLength={300}
          placeholder="Ask a match question…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button
          type="button"
          onClick={speech}
          className="voice-button"
          aria-label="Dictate question"
        >
          <Mic size={15} />
        </button>
        <button
          type="submit"
          className="ask-submit"
          disabled={busy || question.trim().length < 3}
          aria-label="Ask question"
        >
          {busy ? <LoaderCircle className="spin" size={16} /> : <ArrowRight size={17} />}
        </button>
      </form>
      <div className="ask-grounded">
        <ShieldCheck size={12} />
        {enabled
          ? 'Grounded in live data. Never guesswork.'
          : 'Stored-data fallback · AI not configured'}
      </div>
    </section>
  );
}
