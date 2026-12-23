// SPDX-License-Identifier: GPL-3.0-or-later
// Opens the keyboard when a text field is tapped in Google Chrome and Chromium (chrome-osk-fix).
//
// Chrome uses zwp_text_input_v3 (version 1): when a field gets the focus it sends enable + commit, without
// show_input_panel. For version 1 Mutter opens the panel only at a second enable while already focused
// (meta-wayland-text-input.c, text_input_commit_state), which Chrome does not send: the shell has the focus
// (Main.inputMethod.currentFocus) but no request to open the keyboard.
//
// Here, after a short one-finger tap on a Chrome window, if Chrome has a focused field the keyboard is opened with
// Main.keyboard.open. Closing is left to GNOME Shell (focus lost). The text is neither read nor recorded. With the
// option off, or with the screen locked, there is no handler on the stage.
// No private symbol; the rules of visibility.js (show-mode, excluded apps), which wraps Keyboard.open, still apply.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Feature} from './feature.js';

const KEY = 'chrome-osk-fix';
const OPEN_DELAY_MS = 250;           // wait after the release: Chrome has to update the focus
const MAX_TAP_DISTANCE = 20;         // beyond this movement (logical pixels) it is a drag
const MAX_TAP_MS = 500;              // beyond this duration it is a long press
const STALE_TOUCH_MS = 10000;        // finger whose release was lost (for example taken by a grab)
// Chrome, Chromium and their installed web apps (chrome-<32 letters>-<profile>); Flatpak included
const CHROME_WM_CLASS = new RegExp('^(google-chrome(-beta|-unstable)?|chromium(-browser|-freeworld)?|' +
    'com\\.google\\.Chrome(Dev)?|org\\.chromium\\.Chromium|chrome-[a-p]{32}-.+)$', 'i');

export class ChromeOskFix extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'Chrome keyboard fix');
        this._capturedId = 0;
        this._openId = 0;
        this._touches = new Map();   // slot → time of the last event (ms)
        this._tap = null;            // gesture in progress: {x, y, time, valid}
    }

    enable() {
        this._settings.connectObject(`changed::${KEY}`, () => this._update(), this);
        Main.sessionMode.connectObject('updated', () => this._update(), this);
        this._update();
    }

    disable() {
        this._settings.disconnectObject(this);
        Main.sessionMode.disconnectObject(this);
        this._stop();
    }

    _update() {
        if (this._settings.get_boolean(KEY) && !Main.sessionMode.isLocked)
            this._start();
        else
            this._stop();
    }

    _start() {
        if (this._capturedId)
            return;
        this._capturedId = global.stage.connect('captured-event', (_stage, event) => {
            this.safe(() => this._onEvent(event));
            return Clutter.EVENT_PROPAGATE;
        });
    }

    _stop() {
        if (this._capturedId) {
            global.stage.disconnect(this._capturedId);
            this._capturedId = 0;
        }
        this._clearOpenTimer();
        this._touches.clear();
        this._tap = null;
    }

    _clearOpenTimer() {
        if (this._openId) {
            GLib.source_remove(this._openId);
            this._openId = 0;
        }
    }

    _onEvent(event) {
        const type = event.type();
        if (type !== Clutter.EventType.TOUCH_BEGIN && type !== Clutter.EventType.TOUCH_UPDATE &&
            type !== Clutter.EventType.TOUCH_END && type !== Clutter.EventType.TOUCH_CANCEL)
            return;
        const slot = event.get_event_sequence().get_slot();
        const time = event.get_time();
        const [x, y] = event.get_coords();

        if (type === Clutter.EventType.TOUCH_BEGIN) {
            this._onBegin(event, slot, time, x, y);
            return;
        }

        const tap = this._tap;
        if (tap && Math.hypot(x - tap.x, y - tap.y) > MAX_TAP_DISTANCE)
            tap.valid = false;
        if (type === Clutter.EventType.TOUCH_UPDATE) {
            if (this._touches.has(slot))
                this._touches.set(slot, time);
            return;
        }

        this._touches.delete(slot);
        if (tap && type === Clutter.EventType.TOUCH_CANCEL)
            tap.valid = false;
        if (this._touches.size > 0)
            return;
        this._tap = null;
        if (tap?.valid && time - tap.time <= MAX_TAP_MS)
            this._scheduleOpen(tap.x, tap.y);
    }

    _onBegin(event, slot, time, x, y) {
        this._clearOpenTimer();      // a new gesture cancels the pending opening
        for (const [other, last] of this._touches) {
            if (other === slot || time - last > STALE_TOUCH_MS)
                this._touches.delete(other);
        }
        if (this._touches.size === 0) {
            // with the keyboard already open nothing is done: the "hide" key would make it open again
            const valid = !Main.keyboard.visible && this._onWindow(event);
            this._tap = {x, y, time, valid};
        } else if (this._tap) {
            this._tap.valid = false; // several fingers
        }
        this._touches.set(slot, time);
    }

    /** The tap is on a window, not on the panel, notifications, menus, overview or unlock screen. */
    _onWindow(event) {
        const actor = global.stage.get_event_actor(event);
        return !!actor && (global.window_group.contains(actor) || global.top_window_group.contains(actor));
    }

    _scheduleOpen(x, y) {
        this._openId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, OPEN_DELAY_MS, () => {
            this._openId = 0;
            this.safe(() => {
                if (this._chromeFieldAt(x, y))
                    Main.keyboard.open(Main.layoutManager.focusIndex);
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    /** The focused window belongs to Chrome, contains the tapped point and has an active text field. */
    _chromeFieldAt(x, y) {
        if (Main.keyboard.visible || !Main.inputMethod.currentFocus)
            return false;
        const window = global.display.focus_window;
        if (!window || !CHROME_WM_CLASS.test(window.get_wm_class() ?? ''))
            return false;
        const frame = window.get_frame_rect();
        return x >= frame.x && x < frame.x + frame.width && y >= frame.y && y < frame.y + frame.height;
    }
}
