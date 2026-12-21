import React from 'react';

import { RefreshCw, LoaderCircle } from 'lucide-react';

export function ResourceNotice({ error, loading, retry }) {
  return (
    <div className="resource-notice" role={error ? 'alert' : 'status'}>
      {loading ? (
        <>
          <LoaderCircle size={13} className="spin" /> Loading…
        </>
      ) : (
        <>
          <span>{error}</span>
          {retry && (
            <button onClick={retry}>
              <RefreshCw size={12} /> Retry
            </button>
          )}
        </>
      )}
    </div>
  );
}
