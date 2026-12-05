export function Icon({ name }: { name: string }) {
  if (name === 'rave') {
    return (
      <svg viewBox="0 0 64 64" className="landmark">
        <path d="M32 6 44 18H20Z" />
        <path d="M14 24h36v8H14zM18 36h28v6H18zM22 46h20v6H22z" />
        <path d="M8 20 2 32M56 20l6 12M6 40l-6 8M58 40l6 8" />
      </svg>
    );
  }
  if (name === 'house') {
    return (
      <svg viewBox="0 0 64 64" className="landmark">
        <path d="M6 30 32 8l26 22" />
        <path d="M14 28v26h36V28" />
        <path d="M28 54V38h8v16" />
      </svg>
    );
  }
  if (name === 'chamber') {
    return (
      <svg viewBox="0 0 64 64" className="landmark chamber-v">
        <path d="M10 8 32 56 54 8" />
        <path d="M18 8 32 44 46 8" />
      </svg>
    );
  }
  if (name === 'bunker') {
    return (
      <svg viewBox="0 0 64 64" className="landmark">
        <path d="M8 26 32 10l24 16v28H8Z" />
        <path d="M8 40h48M20 40v14M44 40v14M28 18h8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="landmark">
      <path d="M10 18h44v36H10z" />
      <path d="M10 18 32 6l22 12" />
      <path d="M32 28c6 0 8 6 0 14-8-8-6-14 0-14z" />
    </svg>
  );
}

export function Glyph({ d, className = '' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function Building({ name }: { name: string }) {
  if (name === 'rave') {
    return (
      <svg viewBox="0 0 120 96" className="building" aria-hidden="true">
        <path fill="#111" d="M18 78 28 34h64l10 44H18z" />
        <path fill="#f4f4f4" d="M34 22h10v14H34zM54 14h12v22H54zM76 22h10v14H76z" />
        <path fill="#e10600" d="M30 40h60v6H30z" />
        <path fill="#070707" d="M36 50h10v8H36zM52 50h16v8H52zM74 50h10v8H74zM48 64h24v14H48z" />
        <path fill="#f4f4f4" d="M56 64h8v14h-8z" />
        <path fill="#e10600" d="M22 78h76v4H22z" />
      </svg>
    );
  }
  if (name === 'house') {
    return (
      <svg viewBox="0 0 120 96" className="building" aria-hidden="true">
        <path fill="#f4f4f4" d="M8 46 60 10l52 36v6H8z" />
        <path fill="#1a1a1a" d="M18 50h84v32H18z" />
        <path fill="#f4f4f4" d="M28 58h14v12H28zM53 58h14v12H53zM78 58h14v12H78z" />
        <path fill="#e10600" d="M52 68h16v14H52z" />
        <path fill="#070707" d="M57 74h6v8h-6z" />
        <path fill="#f4f4f4" d="M24 50h6v32h-6zM90 50h6v32h-6z" />
      </svg>
    );
  }
  if (name === 'chamber') {
    return (
      <svg viewBox="0 0 120 96" className="building" aria-hidden="true">
        <path fill="#f4f4f4" d="M46 8h28v74H46z" />
        <path fill="#111" d="M52 16h16v46H52z" />
        <path fill="#e10600" d="M52 16h16l-8 28z" />
        <path fill="#070707" d="M56 66h8v16h-8z" />
        <path fill="#111" d="M38 28h8v54h-8zM74 28h8v54h-8z" />
        <path fill="#f4f4f4" d="M40 36h4v8h-4zM76 48h4v8h-4z" />
      </svg>
    );
  }
  if (name === 'garden') {
    return (
      <svg viewBox="0 0 120 96" className="building" aria-hidden="true">
        <path fill="#e10600" d="M14 28h92v8H14z" />
        <path fill="#f4f4f4" d="M22 36h8v40h-8zM90 36h8v40h-8z" />
        <path fill="#1a1a1a" d="M36 48h48v28H36z" />
        <path fill="#f4f4f4" d="M30 44h60l-6 8H36z" />
        <path fill="#e10600" d="M54 58h12v18H54z" />
        <path fill="#f4f4f4" d="M44 62h6v6h-6zM70 62h6v6h-6z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 96" className="building" aria-hidden="true">
      <path fill="#2a2a2a" d="M10 40h100v38H10z" />
      <path fill="#111" d="M6 34h108v10H6z" />
      <path fill="#e10600" d="M16 52h8v8h-8z" />
      <path fill="#070707" d="M32 50h10v16H32zM48 50h10v16H48zM64 50h10v16H64zM80 50h10v16H80z" />
      <path fill="#f4f4f4" d="M34 54h6v4h-6zM66 62h6v4h-6z" />
      <path fill="#3a3a3a" d="M18 78h84v6H18z" />
    </svg>
  );
}

export const ICONS = {
  prev: 'M16 5 7 12l9 7M17 5v14',
  next: 'M8 5l9 7-9 7M7 5v14',
  play: 'M8 5v14l12-7z',
  pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  heart: 'M12 19s-7-4.4-7-9a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 4.6-7 9-7 9z',
  up: 'M12 18V7M7 11l5-5 5 5',
  down: 'M12 6v11M7 13l5 5 5-5',
  cross: 'M6 6l12 12M18 6 6 18',
};
