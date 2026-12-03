import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ComplaintsApi, SoftwareApi, InfraApi } from '../api/resources.js';
import { SearchIcon } from './icons.jsx';

const SOURCES = {
  complaints: {
    roles: ['RCT_EMPLOYEE', 'RCT_NETWORK_ADMIN', 'RCT_VENDOR'],
    label: 'Tickets',
    fetch: () => ComplaintsApi.list().then((r) => r.complaints),
    match: (t, q) => [t.id, t.serial, t.employee, t.category, t.description, t.vendor].some((v) => v?.toLowerCase().includes(q)),
    title: (t) => `${t.id} — ${t.category}`,
    subtitle: (t) => `${t.employee} · ${t.serial}`,
    path: (t, role) =>
      role === 'RCT_VENDOR' ? `/complaints?open=${encodeURIComponent(t.id)}` : `/service-desk?tab=hardware&open=${encodeURIComponent(t.id)}`,
  },
  software: {
    roles: ['RCT_EMPLOYEE', 'RCT_NETWORK_ADMIN'],
    label: 'Software Requests',
    fetch: () => SoftwareApi.list().then((r) => r.requests),
    match: (r, q) => [r.id, r.softwareName, r.employee].some((v) => v?.toLowerCase().includes(q)),
    title: (r) => `${r.id} — ${r.softwareName}`,
    subtitle: (r) => r.employee,
    path: () => '/service-desk?tab=software',
  },
  assets: {
    roles: ['RCT_NETWORK_ADMIN'],
    label: 'Assets',
    fetch: () => InfraApi.assets().then((r) => r.assets),
    match: (a, q) => [a.serial, a.make, a.model, a.assignedEmployeeName, a.vendorName].some((v) => v?.toLowerCase().includes(q)),
    title: (a) => a.serial,
    subtitle: (a) => a.assignedEmployeeName || 'Unassigned',
    path: () => '/service-desk?tab=infrastructure',
  },
};

export function GlobalSearch({ role }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    function onKeyDown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
      if (e.key === 'Escape') setOpen(false);
    }
    function onClickOutside(e) {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const groups = [];
      for (const src of Object.values(SOURCES)) {
        if (!src.roles.includes(role)) continue;
        try {
          const rows = await src.fetch();
          const matches = rows.filter((r) => src.match(r, q)).slice(0, 5);
          if (matches.length) groups.push({ label: src.label, items: matches.map((r) => ({ title: src.title(r), subtitle: src.subtitle(r), path: src.path(r, role) })) });
        } catch {
          // role without access to that resource — skip silently
        }
      }
      if (!cancelled) setResults(groups);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, role]);

  function select(path) {
    setOpen(false);
    setQuery('');
    setResults(null);
    navigate(path);
  }

  const hasResults = results && results.length > 0;

  return (
    <div className="rct-header-search" ref={boxRef} style={{ position: 'relative' }}>
      <SearchIcon />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Search tickets, asset, user, or request…"
      />
      <kbd>⌘K</kbd>
      {open && query.trim().length >= 2 && (
        <div className="rct-search-results">
          {results === null ? (
            <div className="rct-search-empty">Searching…</div>
          ) : !hasResults ? (
            <div className="rct-search-empty">No matches for "{query.trim()}"</div>
          ) : (
            results.map((group) => (
              <div key={group.label} className="rct-search-group">
                <div className="rct-search-group-label">{group.label}</div>
                {group.items.map((item, i) => (
                  <button key={i} className="rct-search-item" onClick={() => select(item.path)}>
                    <span className="t">{item.title}</span>
                    <span className="s">{item.subtitle}</span>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
