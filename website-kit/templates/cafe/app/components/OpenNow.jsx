'use client';
import { useEffect, useState } from 'react';
import { openStatus } from '../hours';

/* Live open/closed chip in Asia/Kolkata. Renders after mount so static HTML never shows a stale state. */
export default function OpenNow() {
  const [s, setS] = useState(null);
  useEffect(() => { const tick = () => setS(openStatus()); tick(); const t = setInterval(tick, 60000); return () => clearInterval(t); }, []);
  if (!s) return <span className="chip chip-idle" aria-hidden="true">&nbsp;</span>;
  return <span className={'chip ' + (s.open ? 'chip-open' : 'chip-closed')} role="status"><i aria-hidden="true" />{s.text}</span>;
}
