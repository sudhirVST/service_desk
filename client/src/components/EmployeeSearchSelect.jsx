import { useEffect, useRef, useState } from 'react';
import { SearchIcon } from './icons.jsx';

// Search-and-select employee picker. `value` is '' (nothing selected, or
// `emptyOption`'s value when given) or an employee id.
export function EmployeeSearchSelect({ employees, value, onChange, placeholder = 'Search employee…', emptyOption }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    function onClickOutside(e) {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const selectedName = value ? employees.find((e) => String(e.id) === String(value))?.name || '' : emptyOption?.label || '';
  const q = query.trim().toLowerCase();
  const filtered = q ? employees.filter((e) => e.name.toLowerCase().includes(q)) : employees;

  function pick(id) {
    onChange(id);
    setQuery('');
    setOpen(false);
  }

  return (
    <div ref={boxRef} style={{ position: 'relative' }}>
      <div className="rct-filter-search">
        <SearchIcon />
        <input
          value={open ? query : selectedName}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setQuery('');
            setOpen(true);
          }}
          placeholder={placeholder}
        />
      </div>
      {open && (
        <div className="rct-search-results">
          {emptyOption && (
            <button type="button" className="rct-search-item" onClick={() => pick('')}>
              <span className="t">{emptyOption.label}</span>
            </button>
          )}
          {filtered.length === 0 ? (
            <div className="rct-search-empty">No matches</div>
          ) : (
            filtered.map((e) => (
              <button type="button" key={e.id} className="rct-search-item" onClick={() => pick(String(e.id))}>
                <span className="t">{e.name}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
