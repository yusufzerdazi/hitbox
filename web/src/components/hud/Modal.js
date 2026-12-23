import React, { useEffect, useRef } from 'react';
import styles from './modal.module.css';
import { Cross } from './icons';

const FOCUSABLE = 'button:not(:disabled), a[href], input, [tabindex="0"]';

// The game listens for keys on document, and swallows Space. Typing a name or
// pressing a focused button mustn't reach it.
export const useKeyGuard = ref => {
    useEffect(() => {
        const element = ref.current;
        const guard = e => {
            if (e.key !== 'Escape') e.stopPropagation();
        };
        element.addEventListener('keydown', guard);
        return () => element.removeEventListener('keydown', guard);
    }, [ref]);
};

const Modal = ({ title, onClose, wide, children }) => {
    const dialog = useRef(null);
    useKeyGuard(dialog);

    useEffect(() => {
        const opener = document.activeElement;
        const element = dialog.current;
        (element.querySelector('input') || element).focus();

        const trap = e => {
            if (e.key !== 'Tab') return;
            const stops = element.querySelectorAll(FOCUSABLE);
            const first = stops[0], last = stops[stops.length - 1];
            const inside = element.contains(document.activeElement) && document.activeElement !== element;
            if (e.shiftKey ? !inside || document.activeElement === first : !inside || document.activeElement === last) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            }
        };
        window.addEventListener('keydown', trap, true);
        return () => {
            window.removeEventListener('keydown', trap, true);
            if (opener && document.contains(opener)) opener.focus();
        };
    }, []);

    return (
        <div className={styles.overlay} onClick={onClose}>
            <div
                ref={dialog}
                className={`hb-panel ${styles.dialog} ${wide ? styles.wide : ''}`}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                tabIndex={-1}
                onClick={e => e.stopPropagation()}
            >
                <div className={styles.header}>
                    <h2 className={styles.title}>{title}</h2>
                    <button type="button" className={`hb-button hb-button-icon ${styles.close}`} onClick={onClose} aria-label="Close">
                        <Cross />
                    </button>
                </div>
                <div className={styles.content}>{children}</div>
            </div>
        </div>
    );
};

export default Modal;
