'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function NavLinks({ items, onNavigate }) {
  const path = usePathname();
  return <>{items.map(([label, href]) => <Link key={href} href={href} onClick={onNavigate} aria-current={path === href || (href !== '/' && path.startsWith(href + '/')) ? 'page' : undefined}>{label}</Link>)}</>;
}
