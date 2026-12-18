'use client';
import { useState } from 'react';
import { Copy } from '../icons';

export default function CopyAddress({ text }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="button ghost" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); } catch {} }}><Copy />{done ? 'Copied' : 'Copy address'}</button>;
}
