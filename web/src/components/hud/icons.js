import React from 'react';

// Blocky icons on a 24 grid that take the text colour. Decorative by default:
// the control they sit in carries the label.
const icon = (children, viewBox = '0 0 24 24') => ({ className }) => (
    <svg className={className} viewBox={viewBox} width="1em" height="1em" fill="currentColor" aria-hidden="true" focusable="false">
        {children}
    </svg>
);

export const Heart = icon(<path d="M4 3h5v2h2v2h2V5h2V3h5v2h2v8h-2v2h-2v2h-2v2h-2v2h-4v-2H8v-2H6v-2H4v-2H2V5h2z" />);
export const Box = icon(<path fillRule="evenodd" d="M2 2h20v20H2zm4 4v12h12V6zm2 0h2l8 8v3z" />);
export const Bolt = icon(<path d="M10 1h9l-4 8h6L8 23l3-10H4z" />);
export const Gear = icon(
    <path fillRule="evenodd" d="M9.500 1h5v3.200l2 .8 2.300-2.300 2.700 2.700L19.200 7.700l.8 1.800H23v5h-3l-.8 1.800 2.300 2.300-2.700 2.700-2.300-2.300-2 .8V23h-5v-3.200l-2-.8-2.300 2.300-2.700-2.700L4.800 16.300 4 14.500H1v-5h3l.8-1.800L2.500 5.400l2.700-2.700L7.500 5l2-.8zM12 8a4 4 0 100 8 4 4 0 000-8z" />
);
export const Cross = icon(<path d="M5 2l7 7 7-7 3 3-7 7 7 7-3 3-7-7-7 7-3-3 7-7-7-7z" />);
export const Crown = icon(<path d="M2 5l5 5 5-7 5 7 5-5v11H2zM2 18h20v3H2z" />);
export const Skull = icon(
    <path fillRule="evenodd" d="M6 2h12v2h3v11h-3v3h-2v4h-3v-3h-2v3H8v-4H6v-3H3V4h3zm1 6v4h4V8zm6 0v4h4V8z" />
);
export const Halo = icon(
    <path fillRule="evenodd" d="M12 5c6 0 10 2.800 10 7s-4 7-10 7S2 16.200 2 12s4-7 10-7zm0 4c-4 0-6 1.300-6 3s2 3 6 3 6-1.300 6-3-2-3-6-3z" />
);
export const Bomb = icon(<path fillRule="evenodd" d="M16 1h6v3h-3v3h-2v2h2v2h1v7h-2v3h-3v2H7v-2H4v-3H2v-7h2V8h3V6h6v1h1V4h2zM7 11v4h2v-4z" />);
export const Clock = icon(<path fillRule="evenodd" d="M8 1h8v3h3v2h2v12h-2v2h-2v2H7v-2H5v-2H3V6h2V4h3zm2.500 6v7H17v-3h-3.500V7z" />);
export const Flag = icon(<path fillRule="evenodd" d="M3 1h3v2h15v12H6v8H3zm3 5v3h4V6zm8 0v3h4V6zm-4 3v3h4V9z" />);
export const Trophy = icon(<path d="M6 2h12v2h4v6h-2v2h-3v2h-3v4h4v4H6v-4h4v-4H7v-2H4v-2H2V4h4zm-2 4v3h2V6zm14 0v3h2V6z" />);
export const Pad = icon(<path fillRule="evenodd" d="M2 6h20v13h-6v-3H8v3H2zm5 2v2H5v2h2v2h2v-2h2v-2H9V8zm8 0v3h3V8z" />);
export const Camera = icon(<path fillRule="evenodd" d="M8 3h8v3h6v15H2V6h6zm4 6a4 4 0 100 8 4 4 0 000-8z" />);
export const Pencil = icon(<path d="M16 2l6 6-2.500 2.500-6-6zM12 6l6 6L8 22H2v-6z" />);
export const Door = icon(<path fillRule="evenodd" d="M5 1h14v22H5zm9 10v3h2v-3z" />);
export const Plus = icon(<path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" />);
export const Minus = icon(<path d="M2 9h20v6H2z" />);
export const ArrowUp = icon(<path d="M12 1l10 11h-6v11H8V12H2z" />);
export const RotatePhone = icon(
    <>
        <path fillRule="evenodd" d="M4 2h22v40H4zm4 5v27h14V7zm5 29v3h4v-3z" />
        <path d="M30 6h14v14h5L41 30l-8-10h5v-8h-8z" />
    </>,
    '0 0 52 44'
);

// The face from the logo, for players who haven't picked an avatar.
export const Face = ({ className }) => (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <g stroke="#1c1c28">
            <ellipse cx="33" cy="44" rx="15" ry="17" fill="#fff" strokeWidth="3" />
            <ellipse cx="67" cy="44" rx="15" ry="17" fill="#fff" strokeWidth="3" />
            <path d="M18 22L42 29M82 22L58 29" fill="none" strokeWidth="6" strokeLinecap="round" />
        </g>
        <circle cx="38" cy="46" r="7" fill="#1c1c28" />
        <circle cx="71" cy="46" r="7" fill="#1c1c28" />
        <path d="M27 67Q50 75 73 67Q72 90 50 90Q28 90 27 67Z" fill="#1c1c28" stroke="#1c1c28" strokeWidth="3" strokeLinejoin="round" />
        <path d="M32 70Q50 76 68 70L67 77Q50 81 33 77Z" fill="#fff" />
    </svg>
);
