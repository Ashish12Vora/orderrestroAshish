'use client';

import { useRef } from 'react';
import NavLinks from './NavLinks';

export default function MobileNav({ items }) {
  const menu = useRef(null);
  const trigger = useRef(null);

  function closeMenu() {
    menu.current.open = false;
  }

  return <details className="mobile-menu" ref={menu} onKeyDown={(event) => {
    if (event.key === 'Escape' && menu.current.open) {
      event.stopPropagation();
      closeMenu();
      trigger.current.focus();
    }
  }}>
    <summary ref={trigger}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
      Menu
    </summary>
    <nav aria-label="Mobile navigation"><NavLinks items={items} onNavigate={closeMenu} /></nav>
  </details>;
}
