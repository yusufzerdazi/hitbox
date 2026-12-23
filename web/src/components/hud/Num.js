import React from 'react';

// UnitBlock's dotted zero reads as an 8 at HUD sizes, so draw it as an O.
const Num = ({ children }) => {
    const text = String(children);
    if (!text.includes('0')) return text;
    return (
        <>
            <span aria-hidden="true">{text.replace(/0/g, 'O')}</span>
            <span className="hb-sr-only">{text}</span>
        </>
    );
};

export default Num;
