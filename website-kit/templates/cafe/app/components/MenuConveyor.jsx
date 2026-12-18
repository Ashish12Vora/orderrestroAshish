'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { menu } from '../site';

// The names come from the actual cafe menu. Category photos are representative.
const dishes = Array.from({ length: Math.max(...menu.map(section => section.items.length)) }, (_, i) =>
  menu.flatMap(section => section.items[i] ? [{ name: section.items[i][0], section: section.id, index: i }] : [])
).flat();
const pictures = {
  'tea-coffee': ['/photos/chai-glass.webp', '/photos/menu-tea-coffee.webp'],
  starters: ['/photos/momos-platter.webp', '/photos/momos-steamer.webp'],
  coolers: ['/photos/menu-tea-coffee.webp'],
  noodles: ['/photos/spread-hero.webp'],
  rolls: ['/photos/menu-rolls.webp'], kebabs: ['/photos/menu-kebabs.webp'],
};

export default function MenuConveyor() {
  const stage = useRef(null);
  const items = useRef([]);
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 1, height = 1, spacing = 190, phase = 0, raf = 0, last = 0, visible = false;
    function measure() { width = node.clientWidth; height = node.clientHeight; spacing = width < 600 ? 150 : 190; }
    function draw() {
      const length = spacing * dishes.length;
      items.current.forEach((element, index) => {
        if (!element) return;
        const x = ((index * spacing + phase) % length) - spacing;
        const v = Math.max(0, Math.min(1, (x / width - .32) / .22));
        const bend = v * v * (3 - 2 * v);
        const y = height * (.507 + .193 * bend);
        element.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        element.style.visibility = x < -spacing || x > width + spacing ? 'hidden' : 'visible';
      });
    }
    function tick(time) {
      raf = 0;
      if (!visible || document.hidden || motion.matches) { last = 0; return; }
      if (last) phase = (phase + Math.min(time - last, 50) * .045) % (spacing * dishes.length);
      last = time; draw(); raf = requestAnimationFrame(tick);
    }
    function start() { last = 0; if (!raf && visible && !document.hidden && !motion.matches) raf = requestAnimationFrame(tick); }
    function changed() { measure(); draw(); start(); }
    const observer = 'IntersectionObserver' in window ? new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; start(); }, { rootMargin: '100px' }) : null;
    if (observer) observer.observe(node); else visible = true;
    const resize = 'ResizeObserver' in window ? new ResizeObserver(changed) : null;
    resize?.observe(node); window.addEventListener('resize', changed); document.addEventListener('visibilitychange', start); motion.addEventListener('change', changed);
    measure(); draw(); start();
    return () => { cancelAnimationFrame(raf); observer?.disconnect(); resize?.disconnect(); window.removeEventListener('resize', changed); document.removeEventListener('visibilitychange', start); motion.removeEventListener('change', changed); };
  }, []);
  return <div className="serving-conveyor" aria-label="A selection from the menu">
    <div className="serving-stage" ref={stage} aria-hidden="true">
      <svg className="serving-belt" viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true"><path className="belt-shadow" d="M -100 152 H 320 C 415 152 435 210 540 210 H 1100" /><path className="belt-edge" d="M -100 152 H 320 C 415 152 435 210 540 210 H 1100" /><path className="belt-surface" d="M -100 152 H 320 C 415 152 435 210 540 210 H 1100" /></svg>
      {dishes.map((item, index) => <div className="serving-item" key={item.name} style={{ transform: `translate3d(${(index - 1) * 190}px, 155px, 0)`, visibility: index < 9 ? 'visible' : 'hidden' }} ref={element => { items.current[index] = element; }}><span className="serving-plate"><img src={pictures[item.section][item.index % pictures[item.section].length]} alt="" loading="eager" /></span><span className="serving-name">{item.name}</span></div>)}
    </div>
    <div className="serving-link"><Link href="/menu" className="button primary">See the full menu</Link></div>
  </div>;
}
