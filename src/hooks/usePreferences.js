import { useEffect, useState } from 'react';

export function useTheme() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || 'light');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    // Follow the system until the fan makes a choice of their own.
    const system = matchMedia('(prefers-color-scheme: dark)');
    const follow = () => {
      if (!localStorage.getItem('krikbuzz-theme')) setTheme(system.matches ? 'dark' : 'light');
    };
    system.addEventListener('change', follow);
    return () => system.removeEventListener('change', follow);
  }, []);
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('krikbuzz-theme', next);
    } catch {}
    setTheme(next);
  };
  return { theme, toggle };
}

export const VIEWS = ['score', 'predict', 'leaderboard', 'chat', 'ask'];
const fromHash = () => {
  const view = location.hash.replace(/^#\//, '');
  return VIEWS.includes(view) ? view : 'score';
};
/** The current section lives in the URL, so Back works and notifications can deep-link. */
export function useView() {
  const [view, setView] = useState(fromHash);
  useEffect(() => {
    const change = () => setView(fromHash());
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  const go = (next) => {
    if (fromHash() !== next) location.hash = `/${next}`;
    setView(next);
  };
  return [view, go];
}
