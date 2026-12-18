'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { openStatus } from '../hours';

/* Online ordering for the Menu page. OrderProvider wraps the existing menu markup; Qty adds a stepper to a menu line and
   CartPanel is the order form. Items come from OrderRestro (id + live price); the server prices the order again on submit. */
const Ctx = createContext(null);
const inr = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const newKey = () => (globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random().toString(36).slice(2, 12));

export function OrderProvider({ items, children }) {
  // Cart lines are variants: the same item with different modifiers is a
  // separate line (key = item id + sorted modifier ids), each with quantity.
  const [cart, setCart] = useState({}); // key -> { id, quantity, modifierIds }
  const [contact, setContact] = useState({ name: '', phone: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [placed, setPlaced] = useState(null);
  const [status, setStatus] = useState(null);
  const [hydrated, setHydrated] = useState(false);
  const [hours, setHours] = useState(null);
  const [pickerFor, setPickerFor] = useState(null); // item name whose modifier picker is open
  const key = useRef(newKey());
  const pending = useRef(false);
  const byId = useMemo(() => Object.fromEntries(Object.entries(items).map(([name, v]) => [v.id, { name, ...v }])), [items]);
  const lineKey = (id, modifierIds = []) => `${id}|${[...modifierIds].sort().join(',')}`;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('cafe-order') || '{}');
      if (saved.cart) {
        // Older saves were {itemId: quantity}; keep only well-formed lines
        // whose item is still on the menu and not paused.
        const restored = {};
        for (const l of Object.values(saved.cart)) {
          if (l && typeof l === 'object' && byId[l.id] && !byId[l.id].paused && Number.isInteger(l.quantity) && l.quantity > 0) {
            const modifierIds = Array.isArray(l.modifierIds) ? l.modifierIds.filter((m) => typeof m === 'string') : [];
            restored[lineKey(l.id, modifierIds)] = { id: l.id, quantity: Math.min(20, l.quantity), modifierIds };
          }
        }
        setCart(restored);
      }
      if (saved.contact) setContact({ name: String(saved.contact.name || ''), phone: String(saved.contact.phone || '') });
      if (saved.key) key.current = saved.key;
      if (saved.placed && Date.now() - saved.placed.at < 6 * 3600_000) setPlaced(saved.placed);
    } catch {}
    setHydrated(true);
    const tick = () => setHours(openStatus());
    tick();
    const t = setInterval(tick, 60000);
    return () => clearInterval(t);
  }, [byId]);

  useEffect(() => {
    if (!hydrated) return;
    try { localStorage.setItem('cafe-order', JSON.stringify({ cart, contact, key: key.current, placed })); } catch {}
  }, [hydrated, cart, contact, placed]);

  useEffect(() => {
    if (!placed) return undefined;
    let stop = false;
    const poll = async () => {
      try {
        const r = await fetch(`/api/order/${placed.id}`);
        if (stop) return;
        if (r.ok) setStatus(await r.json()); else if (r.status === 404) setPlaced(null);
      } catch {}
    };
    poll();
    const t = setInterval(poll, 8000);
    return () => { stop = true; clearInterval(t); };
  }, [placed]);

  const modifierPrice = (item, modifierIds) => {
    let sum = 0;
    for (const g of item.modifierGroups ?? []) for (const m of g.modifiers ?? []) if (modifierIds.includes(m.id)) sum += Number(m.priceAdjustment) || 0;
    return sum;
  };
  const defaultModifiers = (item) => (item.modifierGroups ?? []).flatMap((g) => (g.modifiers ?? []).filter((m) => m.isDefault).map((m) => m.id));
  const lines = Object.values(cart)
    .filter((l) => byId[l.id])
    .map((l) => {
      const it = byId[l.id];
      const mods = (it.modifierGroups ?? []).flatMap((g) => (g.modifiers ?? []).filter((m) => l.modifierIds.includes(m.id)));
      return { ...it, id: l.id, quantity: l.quantity, modifierIds: l.modifierIds, modifiers: mods, unitPrice: it.price + modifierPrice(it, l.modifierIds) };
    });
  const total = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const set = (id, q, modifierIds = []) => setCart((c) => {
    const k = lineKey(id, modifierIds);
    const n = { ...c };
    if (q <= 0) delete n[k];
    else n[k] = { id, quantity: Math.min(q, 20), modifierIds: [...modifierIds].sort() };
    return n;
  });
  const qtyOf = (id, modifierIds = []) => cart[lineKey(id, modifierIds)]?.quantity ?? 0;
  const hasItem = (id) => Object.values(cart).some((l) => l.id === id);

  async function submit(event) {
    event.preventDefault();
    if (pending.current || !lines.length) return;
    const notes = new FormData(event.currentTarget).get('notes');
    pending.current = true; setSending(true); setError('');
    try {
      const r = await fetch('/api/order', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idempotencyKey: key.current, customerName: contact.name, customerPhone: contact.phone, notes, items: lines.map((l) => ({ menuItemId: l.id, quantity: l.quantity, ...(l.modifierIds.length ? { modifierIds: l.modifierIds } : {}) })) }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || 'We could not place your order.');
      setPlaced({ ...d, at: Date.now() }); setStatus(null); setCart({}); key.current = newKey();
    } catch (e) {
      setError(e.message || 'We could not place your order. Please try again.');
    } finally { pending.current = false; setSending(false); }
  }

  const value = { byId, items, cart, set, qtyOf, hasItem, lines, total, count, contact, setContact, sending, error, submit, placed, setPlaced, status, setStatus, hours, pickerFor, setPickerFor, defaultModifiers };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function Qty({ name }) {
  const o = useContext(Ctx);
  const [sel, setSel] = useState(null);
  useEffect(() => { if (o?.pickerFor !== name) setSel(null); }, [o?.pickerFor, name]);
  if (!o) return null;
  const it = o.items[name];
  if (!it) return null;
  if (it.paused) return <small className="order-paused">Unavailable now</small>;
  const groups = (it.modifierGroups ?? []).filter((g) => (g.modifiers ?? []).length);
  const defaults = o.defaultModifiers(it);

  if (!groups.length) {
    const q = o.qtyOf(it.id);
    return <span className="stepper">
      <button type="button" aria-label={`Remove one ${name}`} onClick={() => o.set(it.id, q - 1)} disabled={!q}>−</button>
      <output aria-label={`${name} quantity`}>{q}</output>
      <button type="button" aria-label={`Add one ${name}`} onClick={() => o.set(it.id, q + 1)}>+</button>
    </span>;
  }

  // Items with options: + opens the picker; confirming adds that exact
  // variant as its own cart line. The stepper adjusts the default
  // variant (the one the picker pre-selects).
  const openPicker = () => {
    setSel(o.defaultModifiers(it));
    o.setPickerFor(name);
  };
  const pickerOpen = o.pickerFor === name;
  const dq = o.qtyOf(it.id, defaults);
  const inCart = o.hasItem(it.id);
  const valid = sel && groups.every((g) => sel.filter((id) => g.modifiers.some((m) => m.id === id)).length >= (g.isRequired ? Math.max(1, g.minSelect) : g.minSelect));
  return <span className="stepper-wrap">
    <span className="stepper">
      <button type="button" aria-label={`Remove one ${name}`} onClick={() => o.set(it.id, dq - 1, defaults)} disabled={!dq}>−</button>
      <output aria-label={`${name} quantity`}>{dq}</output>
      <button type="button" aria-label={inCart ? `Choose options for ${name}` : `Add ${name} with options`} onClick={openPicker}>+</button>
    </span>
    {pickerOpen && sel && (
      <span className="modifier-picker" role="dialog" aria-label={`Options for ${name}`}>
        {groups.map((g) => {
          const min = g.isRequired ? Math.max(1, g.minSelect) : g.minSelect;
          const picked = sel.filter((id) => g.modifiers.some((m) => m.id === id));
          return <span key={g.id} className="modifier-group">
            <span className="modifier-group-name">{g.name} <small>{min > 0 ? `pick ${min}–${g.maxSelect}` : `up to ${g.maxSelect}`}</small></span>
            {g.modifiers.map((m) => {
              const on = sel.includes(m.id);
              return <label key={m.id} className="modifier-option">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => setSel((prev) => {
                    const next = e.target.checked ? [...prev, m.id] : prev.filter((x) => x !== m.id);
                    const groupCount = next.filter((x) => g.modifiers.some((mm) => mm.id === x)).length;
                    return e.target.checked && groupCount > g.maxSelect ? prev : next;
                  })}
                />
                <span>{m.name}{Number(m.priceAdjustment) > 0 ? ` (+${inr(Number(m.priceAdjustment))})` : ''}</span>
              </label>;
            })}
            <small className="modifier-hint">{picked.length < min ? `Pick ${min - picked.length} more` : 'Good'}</small>
          </span>;
        })}
        <span className="modifier-actions">
          <button type="button" className="button ghost" onClick={() => o.setPickerFor(null)}>Cancel</button>
          <button
            type="button"
            className="button primary"
            disabled={!valid}
            onClick={() => { o.set(it.id, o.qtyOf(it.id, sel) + 1, sel); o.setPickerFor(null); }}
          >
            Add {name}
          </button>
        </span>
      </span>
    )}
  </span>;
}

export function CartPanel() {
  const o = useContext(Ctx);
  if (!o) return null;
  const { placed, status, hours } = o;
  if (placed) {
    const rejected = status?.acceptance === 'REJECTED' || status?.status === 'CANCELLED';
    const accepted = status?.acceptance === 'ACCEPTED';
    return <section className="order-done" id="order" role="status"><h2>{rejected ? 'Sorry, we couldn’t take this order' : 'Thank you, your order is in!'}</h2>
      <p>Order number <b>{placed.orderNumber}</b>{placed.total != null && <> · total <b>{inr(placed.total)}</b></>}</p>
      <p>{rejected ? 'Please call the cafe and we’ll sort it out.' : accepted ? 'The kitchen has accepted your order. Pay at the counter when you collect.' : 'Waiting for the cafe to confirm. Keep this page open; it updates by itself.'}</p>
      <button type="button" className="button ghost dark" onClick={() => { o.setPlaced(null); o.setStatus(null); }}>Start a new order</button></section>;
  }
  return <form className="order-cart order-panel" id="order" aria-label="Your order" onSubmit={o.submit}><h2 className="h3">Order online for pickup</h2>
    {o.lines.length ? <ul>{o.lines.map((l) => <li key={`${l.id}|${l.modifierIds.join(',')}`}><span>{l.quantity} × {l.name}{l.modifiers.length > 0 && <small> ({l.modifiers.map((m) => m.name).join(', ')})</small>}</span><b>{inr(l.unitPrice * l.quantity)}</b></li>)}</ul> : <p className="order-note">Tap + on any item above to start your order.</p>}
    <p className="order-total"><span>Total ({o.count} {o.count === 1 ? 'item' : 'items'})</span><b>{inr(o.total)}</b></p>
    <label>Your name<input name="name" value={o.contact.name} onChange={(e) => o.setContact((c) => ({ ...c, name: e.target.value }))} required maxLength={80} autoComplete="name" /></label>
    <label>Mobile number<input name="phone" value={o.contact.phone} onChange={(e) => o.setContact((c) => ({ ...c, phone: e.target.value }))} required type="tel" inputMode="tel" maxLength={20} pattern="\+?[0-9 ()\-]{6,20}" autoComplete="tel" /></label>
    <label>Note for the kitchen (optional)<textarea name="notes" maxLength={300} rows={2} /></label>
    {hours && !hours.open && <p className="order-note" role="status">{hours.text}. You can order now; the cafe will see it when it opens.</p>}
    <p className="order-note">Pickup only. Pay at the counter when you collect.</p>
    {o.error && <p className="order-error" role="alert">{o.error}</p>}
    <button className="button primary" type="submit" disabled={o.sending || !o.lines.length}>{o.sending ? 'Placing order…' : `Place order · ${inr(o.total)}`}</button>
  </form>;
}

/* Small bar that follows the visitor down the menu once something is in the order. */
export function OrderBar() {
  const o = useContext(Ctx);
  if (!o || !o.count || o.placed) return null;
  return <a className="order-bar" href="#order"><span>{o.count} {o.count === 1 ? 'item' : 'items'} · {inr(o.total)}</span><b>View order</b></a>;
}
