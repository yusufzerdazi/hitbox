import Utils from '../../utils';

// Mouse, wheel and touch camera controls. `stage` exposes panBy(dx, dy) in
// screen pixels, setScale(scale, max) and resetCamera(). Returns a function
// that removes every listener.
export default function attachCameraControls(canvas, stage){
    const cleanups = [];
    const on = (target, type, handler, options) => {
        target.addEventListener(type, handler, options);
        cleanups.push(() => target.removeEventListener(type, handler, options));
    };

    let dragging = false;
    on(canvas, 'mousedown', () => { dragging = true; });
    on(window, 'mouseup', () => { dragging = false; });
    on(window, 'mousemove', e => {
        if(dragging) stage.panBy(e.movementX, e.movementY);
    });
    on(canvas, 'wheel', e => {
        e.preventDefault();
        stage.setScale(stage.scale - e.deltaY * 0.0005);
    }, { passive: false });

    if(Utils.isTouchDevice()){
        let last = null;
        let pinch = 0;
        let lastTap = 0;
        on(canvas, 'touchstart', e => {
            e.preventDefault();
            if(e.touches.length === 1){
                const now = Date.now();
                if(now - lastTap < 300){
                    lastTap = 0;
                    stage.resetCamera();
                    return;
                }
                lastTap = now;
                last = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            } else if(e.touches.length === 2){
                lastTap = 0;
                last = null;
                pinch = Utils.getDistance(e.touches[0], e.touches[1]);
            }
        }, { passive: false });
        on(canvas, 'touchmove', e => {
            e.preventDefault();
            if(e.touches.length === 1 && last){
                const { clientX, clientY } = e.touches[0];
                stage.panBy(clientX - last.x, clientY - last.y);
                last = { x: clientX, y: clientY };
            } else if(e.touches.length === 2){
                const distance = Utils.getDistance(e.touches[0], e.touches[1]);
                if(pinch > 0) stage.setScale(stage.scale * distance / pinch, 3);
                pinch = distance;
            }
        }, { passive: false });
        const end = e => {
            e.preventDefault();
            pinch = 0;
            last = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
        };
        on(canvas, 'touchend', end, { passive: false });
        on(canvas, 'touchcancel', end, { passive: false });
    }

    return () => cleanups.forEach(f => f());
}
