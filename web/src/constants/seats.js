// Several people can play on one device. Whoever logged in is in seat 0, with the keyboard
// or a controller, and the others each have a controller and a seat from 1 up.
export const MAX_GUESTS = 4;    // the server's limit too

// So that everyone can find themself: their name, the marker over it and their health. The
// server gives guests the same colours.
export const SEAT_COLOURS = ['#ffe04a', '#5fe3ff', '#ff94dc', '#a4f55c', '#ffa552'];

// Which seat on this device a player's in, from their key in the server's state, or -1 if
// they're playing somewhere else.
export const seatOf = (key, sessionId) => {
    if (!sessionId || !key.startsWith(sessionId)) return -1;
    if (key === sessionId) return 0;
    return key[sessionId.length] === ':' ? Number(key.slice(sessionId.length + 1)) : -1;
};
