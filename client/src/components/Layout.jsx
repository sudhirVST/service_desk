import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { GlobalSearch } from './GlobalSearch.jsx';
import {
  BuildingIcon,
  HomeIcon,
  LaptopIcon,
  TicketStackIcon,
  ChevronDownIcon,
  ChevronRightIcon,
} from './icons.jsx';

const NAV = [
  {
    label: 'Service Desk',
    icon: TicketStackIcon,
    roles: ['RCT_EMPLOYEE', 'RCT_NETWORK_ADMIN'],
    base: '/service-desk',
    children: [
      { tab: 'analytics', label: 'Analytics', adminOnly: true },
      { tab: 'infrastructure', label: 'Asset Management', adminOnly: true },
      { tab: 'hardware', label: 'Device Problems' },
      { tab: 'software', label: 'Software Requests' },
    ],
  },
  { to: '/complaints', label: 'Device Complaints', icon: LaptopIcon, roles: ['RCT_VENDOR'], group: 'Tickets' },
];

const PAGE_GROUP = {
  '/service-desk': 'Service Desk',
  '/complaints': 'Device Complaints',
};

function Breadcrumb({ pathname }) {
  const label = PAGE_GROUP[pathname] || '';
  return (
    <div className="rct-breadcrumb">
      <Link to="/dashboard">
        <HomeIcon width="13" height="13" />
      </Link>
      <ChevronRightIcon />
      <span className="current">{label}</span>
    </div>
  );
}

export function Layout({ pathname, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const items = NAV.filter((item) => item.roles.includes(user.role));
  const currentTab = new URLSearchParams(location.search).get('tab') || 'hardware';

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="rct-app">
      <div className="rct-shell">
        <aside className="rct-sidebar">
          <div className="rct-brand">
            <div className="rct-brand-mark" style={{ background: 'none', color: 'var(--rct-accent)' }}>
              <BuildingIcon />
            </div>
            <div className="rct-brand-text">
              <strong style={{ color: 'var(--rct-text)' }}>Vasista Infra Service Desk</strong>
              <span style={{ textTransform: 'none', letterSpacing: 0 }}>VISD &middot; IT Operations &amp; Support</span>
            </div>
          </div>
          <nav className="rct-nav">
            {items.map((item) => {
              const visibleChildren = item.children?.filter((c) => !c.adminOnly || user.role === 'RCT_NETWORK_ADMIN');
              return item.children ? (
                <div key={item.label} className="rct-nav-group">
                  <NavLink to={`${item.base}?tab=${visibleChildren[0].tab}`} className="rct-nav-item">
                    <item.icon />
                    <span>{item.label}</span>
                  </NavLink>
                  <div className="rct-nav-subitems">
                    {visibleChildren.map((c) => (
                        <NavLink
                          key={c.tab}
                          to={`${item.base}?tab=${c.tab}`}
                          className={() => `rct-nav-subitem${pathname === item.base && currentTab === c.tab ? ' active' : ''}`}
                        >
                          {c.label}
                        </NavLink>
                      ))}
                  </div>
                </div>
              ) : (
                <NavLink key={item.label} to={item.to} className={() => `rct-nav-item${pathname === item.to ? ' active' : ''}`}>
                  <item.icon />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="rct-sidebar-foot rct-profile">
            <button className="rct-profile-btn" onClick={() => setMenuOpen((v) => !v)}>
              <div className="rct-avatar">{user.initials}</div>
              <div className="rct-user-text">
                <span className="rct-uname">{user.name}</span>
                <span className="rct-urole">{user.roleLabel}</span>
              </div>
              <ChevronDownIcon />
            </button>
            {menuOpen && (
              <div className="rct-profile-menu up" onMouseLeave={() => setMenuOpen(false)}>
                <button onClick={handleLogout}>Sign out</button>
              </div>
            )}
          </div>
        </aside>

        <div className="rct-main">
          <header className="rct-header">
            <Breadcrumb pathname={pathname} />
            <GlobalSearch role={user.role} />
          </header>
          <main className="rct-content">{children}</main>
        </div>
      </div>
    </div>
  );
}
