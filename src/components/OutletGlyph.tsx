import type { Outlet } from '../services/spaceUseService';

export default function OutletGlyph({ status }: { status: Outlet['status'] }) {
  const color = status === 'usable' ? '#136a3d' : status === 'not-working' ? '#a32828' : '#505862';
  return (
    <g transform="scale(0.27)">
      <circle r="11" fill="white" stroke={color} strokeWidth="2" />
      <rect x="-5" y="-7" width="10" height="14" rx="3" fill="white" stroke={color} strokeWidth="1.5" />
      <path d="M-2.5 -4v3 M2.5 -4v3 M-1 3h2" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      {status === 'not-working' && <path d="M-8 8L8 -8" stroke={color} strokeWidth="2" />}
      {status === 'unknown' && <text x="8" y="-6" fontSize="9" fontWeight="bold" fill={color}>?</text>}
    </g>
  );
}
