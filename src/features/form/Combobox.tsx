import { useEffect, useId, useMemo, useRef, useState } from 'react';

interface Props {
  id: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  invalid?: boolean;
  /** Opsi yang ditawarkan bila pencarian tidak menemukan hasil (mis. "Isi Cabang Manual"). */
  fallback?: string;
}

/** Dropdown yang bisa dicari, seperti kolom pilihan di Tally. */
export function Combobox({ id, value, options, onChange, invalid, fallback }: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const found = q ? options.filter((o) => o.toLowerCase().includes(q)) : options;
    return found.length === 0 && fallback ? [fallback] : found;
  }, [options, query, fallback]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, listId]);

  const pick = (v: string) => {
    onChange(v);
    setQuery('');
    setOpen(false);
  };

  return (
    <div className="combo" ref={wrap}>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-invalid={invalid}
        autoComplete="off"
        value={open ? query : value}
        placeholder={value && open ? value : undefined}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyPress={(e) => {
          if (e.key === 'Enter') e.preventDefault(); // Enter di dropdown hanya memilih, tidak mengirim form
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, shown.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const v = open ? shown[active] : undefined;
            if (v) pick(v);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      <span className="chev" aria-hidden="true">⌄</span>
      {open && (
        <ul className="combo-list" role="listbox" id={listId}>
          {shown.length === 0 && <li className="combo-empty">Tidak ada hasil</li>}
          {shown.map((o, i) => (
            <li
              key={o}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o === value}
              className={i === active ? 'on' : undefined}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
            >
              {o}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
