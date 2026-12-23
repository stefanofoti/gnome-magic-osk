// Real taps with a virtual touchscreen (Clutter), to test gestures such as the long press.
// Defines globalThis.oskTouch(steps): steps = [[ms to wait, 'down'|'move'|'up', x, y], …] in stage coordinates;
// returns a Promise. oskCenter(name) gives the centre of a key (tap.js).
(() => {
    const {Clutter, GLib} = imports.gi;
    const seat = global.stage.context.get_backend().get_default_seat();
    globalThis._oskTouchDev ??= seat.create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const dev = globalThis._oskTouchDev;
    const wait = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { r(); return GLib.SOURCE_REMOVE; }));
    const now = () => GLib.get_monotonic_time();
    globalThis.oskCenter = name => {
        const k = oskFind(name)?.keyButton;
        if (!k) return null;
        const [x, y] = k.get_transformed_position(), [w, h] = k.get_transformed_size();
        return [x + w / 2, y + h / 2];
    };
    globalThis.oskTouch = async steps => {
        for (const [ms, what, x, y] of steps) {
            if (ms) await wait(ms);
            if (what === 'down') dev.notify_touch_down(now(), 0, x, y);
            else if (what === 'move') dev.notify_touch_motion(now(), 0, x, y);
            else dev.notify_touch_up(now(), 0);
        }
        await wait(300);
        return 'ok';
    };
    return 'ok';
})()
