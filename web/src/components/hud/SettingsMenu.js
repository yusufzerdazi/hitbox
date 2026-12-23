import React, { useRef } from 'react';
import styles from './styles.module.css';
import beer from '../../assets/images/beer.png';
import { useKeyGuard } from './Modal';
import { Camera, Door, Face, Minus, Pad, Pencil, Plus, Trophy } from './icons';

const Option = ({ icon: Icon, onClick, children }) => (
    <button type="button" className={`hb-button ${styles.option}`} onClick={onClick}>
        <span className={styles.optionIcon}><Icon /></span>
        {children}
    </button>
);

const SettingsMenu = ({ hud, isMobile, cameraType, admin, onAddAI, onRemoveAI }) => {
    const menu = useRef(null);
    useKeyGuard(menu);

    return (
        <div ref={menu} className={`hb-panel ${styles.settings}`} role="group" aria-label="Settings">
            <div className={styles.settingsTitle}>Settings</div>
            <Option icon={Trophy} onClick={hud.showLeaderboard}>Leaderboard</Option>
            <Option icon={Pad} onClick={hud.showControls}>{isMobile ? 'Touch Controls' : 'Controls'}</Option>
            {!isMobile && (
                <>
                    <Option icon={Camera} onClick={hud.toggleCamera}>Camera: {cameraType}</Option>
                    <Option icon={Face} onClick={hud.showAvatarSelection}>Change Avatar</Option>
                    <Option icon={Pencil} onClick={hud.showNameChange}>Change Name</Option>
                    <Option icon={Door} onClick={hud.createPrivateRoom}>Create Private Room</Option>
                    {admin && <Option icon={Plus} onClick={onAddAI}>Add AI</Option>}
                    {admin && <Option icon={Minus} onClick={onRemoveAI}>Remove AI</Option>}
                </>
            )}
            <div className={styles.settingsTitle}>Info</div>
            <div className={styles.links}>
                <a className={`hb-button ${styles.link}`} href="https://yusuf.zerdazi.com" target="_blank" rel="noopener noreferrer">
                    <img src="/yz.svg" alt="" />
                    Website
                </a>
                <a className={`hb-button ${styles.link}`} href="https://www.buymeacoffee.com/yusufzerdazi" target="_blank" rel="noopener noreferrer">
                    <img src={beer} alt="" />
                    Buy Me A Coffee
                </a>
            </div>
        </div>
    );
};

export default SettingsMenu;
