// Test functions loaded into the test shell with org.gnome.Shell.Eval (tests only: not part of the extension).
// Taps, pointer and keys go through Clutter virtual devices, hence through the compositor: no DevTools and no
// JavaScript events inside the browser.
(() => {
    const {Clutter, GLib, Gio, Shell} = imports.gi;
    const seat = global.stage.context.get_backend().get_default_seat();
    const device = type => seat.create_virtual_device(type);
    const touch = device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const pointer = device(Clutter.InputDeviceType.POINTER_DEVICE);
    const keys = device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const now = () => GLib.get_monotonic_time();
    const kb = () => Main.keyboard._keyboard;
    const windows = () => global.get_window_actors().map(a => a.meta_window);
    const rect = r => [r.x, r.y, r.width, r.height];
    const centre = a => {
        const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
        return [Math.round(x + w / 2), Math.round(y + h / 2)];
    };
    const keysOf = page => page?.get_children().filter(c => c.keyButton) ?? [];
    const keyName = k => k.keyButton.get_label?.() || k._icon?.icon_name || '';

    const T = globalThis.T = {
        visibility: [],
        shots: {},

        down: (slot, x, y) => touch.notify_touch_down(now(), slot, x, y),
        motion: (slot, x, y) => touch.notify_touch_motion(now(), slot, x, y),
        up: slot => touch.notify_touch_up(now(), slot),

        move: (x, y) => pointer.notify_absolute_motion(now(), x, y),
        button: pressed => pointer.notify_button(now(), Clutter.BUTTON_PRIMARY,
            pressed ? Clutter.ButtonState.PRESSED : Clutter.ButtonState.RELEASED),

        press(keyval) {
            keys.notify_keyval(now(), keyval, Clutter.KeyState.PRESSED);
            keys.notify_keyval(now() + 1000, keyval, Clutter.KeyState.RELEASED);
        },

        // a headless shell has no "real" touchscreen: declare touch mode, as on a tablet without a keyboard.
        // From then on the rule of the shell applies: the keyboard exists if the last device is the touchscreen.
        simulateTouchMode() {
            seat.get_touch_mode = () => true;
            Main.keyboard._syncEnabled();
            return 'ok';
        },

        /** state of the tested module, to diagnose a failed case */
        fix() {
            const ext = Main.extensionManager.lookup('gnome-magic-osk@stefanofoti.github.io')?.stateObj;
            const f = ext?._active?.find(a => a[0] === 'chromeOskFix')?.[1];
            return {active: !!f, connected: !!f?._capturedId, on: f?._settings.get_boolean('chrome-osk-fix'),
                touches: f ? [...f._touches.keys()] : null};
        },

        state() {
            const w = global.display.focus_window;
            return {
                visible: !!Main.keyboard.visible,
                exists: !!kb(),
                focus: !!Main.inputMethod.currentFocus,
                touchMode: seat.get_touch_mode(),
                cls: w?.get_wm_class() ?? null,
            };
        },

        /** window whose wm_class matches the expression: title, rectangle and offset on the screen */
        win(pattern) {
            const re = new RegExp(pattern, 'i');
            const w = windows().find(x => re.test(x.get_wm_class() ?? '') && !x.is_attached_dialog() && x.get_title());
            if (!w)
                return null;
            const actor = w.get_compositor_private();
            const buffer = w.get_buffer_rect();
            const [ax, ay] = actor.get_transformed_position();
            return {title: w.get_title(), cls: w.get_wm_class(), frame: rect(w.get_frame_rect()),
                offset: [Math.round(ax - buffer.x), Math.round(ay - buffer.y)], wayland: w.get_client_type() === 0};
        },

        activate(pattern, maximize) {
            const re = new RegExp(pattern, 'i');
            const w = windows().find(x => re.test(x.get_wm_class() ?? '') && x.get_title());
            if (!w)
                return false;
            Main.overview.hide();
            if (maximize)
                w.maximize();
            Main.activateWindow(w);
            return true;
        },

        closeWindows(pattern) {
            const re = new RegExp(pattern, 'i');
            for (const w of windows()) {
                if (re.test(w.get_wm_class() ?? ''))
                    w.delete(global.get_current_time());
            }
            return true;
        },

        /** centre of a key of the on-screen keyboard, by label or icon name */
        osk(name) {
            const k = keysOf(kb()?._currentPage).find(c => [name, `${name}-symbolic`].includes(keyName(c)));
            return k ? centre(k.keyButton) : null;
        },

        level(name) {
            kb()._setActiveLevel(name);
            return true;
        },

        /** geometry of the current level, to be read after it has been drawn */
        page() {
            const origin = kb().get_transformed_position();
            return {size: [Math.round(kb().width), Math.round(kb().height)],
                keys: keysOf(kb()._currentPage).map(k => {
                    const [x, y] = k.keyButton.get_transformed_position();
                    const [w, h] = k.keyButton.get_transformed_size();
                    return [keyName(k), Math.round(x - origin[0]), Math.round(y - origin[1]), Math.round(w), Math.round(h)];
                })};
        },

        levels: () => Object.keys(kb()?._layers ?? {}),

        screenshot(path) {
            const stream = Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.NONE, null);
            const shot = new Shell.Screenshot();
            shot.screenshot(false, stream).then(() => {
                stream.close(null);
                T.shots[path] = true;
            }).catch(e => {
                T.shots[path] = String(e);
            });
            return true;
        },
    };
    Main.keyboard.connect('visibility-changed', () => T.visibility.push(!!Main.keyboard.visible));
    return 'ok';
})()
