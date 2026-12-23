import React from 'react';
import styles from './styles.module.css';

const LoadingOverlay = ({ isVisible }) => {
    if (!isVisible) return null;

    return (
        <div className={styles.overlay} role="status">
            <div className={`hb-panel ${styles.content}`}>
                <div className="hb-spinner" />
                <h2>Loading</h2>
                <p>Please wait while the server scales up...</p>
            </div>
        </div>
    );
};

export default LoadingOverlay;
