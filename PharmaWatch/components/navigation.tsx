'use client';
import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
const links = [
  ['/dashboard', 'Dashboard'],
  ['/compare', 'Compare'],
  ['/models', 'Model validation'],
  ['/admin', 'Analyst'],
];
export function Navigation() {
  const [menu, setMenu] = useState(false);
  const path = usePathname();
  return (
    <header className="site-head">
      <div className="site-head-inner">
        <a className="skip-link" href="#content">
          Skip to content
        </a>
        <Link href="/" aria-label="PharmaWatch home" className="wordmark">
          <i>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-mark.png" alt="" width={40} height={40} />
          </i>
          Pharma<span>Watch</span>
        </Link>
        <nav
          aria-label="Main navigation"
          className={'site-nav ' + (menu ? 'open' : '')}
        >
          {links.map(([href, title]) => (
            <Link
              href={href}
              key={href}
              aria-current={path === href ? 'page' : undefined}
              onClick={() => setMenu(false)}
            >
              {title}
            </Link>
          ))}
        </nav>
        <div className="nav-utilities">
          <Button asChild className="nav-report">
            <Link href="/report">
              <Plus size={16} />
              Report
            </Link>
          </Button>
          <button
            className="icon-button nav-menu"
            aria-label="Navigation menu"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
    </header>
  );
}
