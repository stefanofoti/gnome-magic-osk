// SPDX-License-Identifier: GPL-3.0-or-later
// When the keyboard appears: show-mode, panel-button, blocked-apps.
//
// Existence of the keyboard: KeyboardManager._syncEnabled creates the keyboard if the system key screen-keyboard-enabled
// is true, or in touch mode with a touchscreen as the last device; the signal handlers call it already bound, so it
// cannot be wrapped. The extension does not touch the system key: it wraps get_boolean of the KeyboardManager's
// Gio.Settings instance only, which answers true for that key with show-mode = always or while the panel button has
// opened the keyboard outside touch mode.
// Automatic opening: upstream opens the keyboard from _onKeyFocusChanged (fields of the shell) and from
// _onKeyboardStateChanged (fields of the apps), always with Keyboard.open. The wrap of open stops it with
// show-mode = never or if the focused app is excluded (the swipe from the edge, which goes through gestureActivate, and
// the button still work). On the unlock screen upstream always decides: there the keyboard is needed for the password.
// Unlock screen: upstream creates the keyboard only if the last device used is the touchscreen. After detaching the
// physical keyboard, or after suspend, it would only be created at the first tap, with the password field already
// focused, and would not open. With the screen locked in touch mode it is therefore made to exist at once, and a
// keyboard created with a field already focused is opened (wrap of _setupKeyboard).
// Button: opens and closes the keyboard; if upstream does not keep it enabled the button has it created, and when it
// closes lets it be destroyed again (as before the tap). Destruction waits for the end of the closing animation:
// visibility-changed arrives inside _animateHide, and destroying the keyboard there interrupts the closing and makes
// the KeyboardManager handler fail. For the same reason a change of show-mode with the keyboard open is applied after
// it closes.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {KEYBOARD_ANIMATION_TIME} from 'resource:///org/gnome/shell/ui/keyboard.js';
import {M, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {createPanelButton} from './panel-button.js';

const SHOW_KEYBOARD = 'screen-keyboard-enabled';
const SYNC_DELAY_MS = KEYBOARD_ANIMATION_TIME + 100;     // after the closing animation

export class Visibility extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'visibility');
        this._forced = false;            // keyboard made to exist by the button
        this._manual = 0;                // manual opening (swipe, button) in progress
        this._button = null;
        this._a11ySettings = null;
        this._pendingSync = false;       // change of rules to apply when the keyboard closes
        this._syncId = 0;
        this._openIdleId = 0;
        this._seat = null;
    }

    enable() {
        const self = this;
        const kbProto = keyboardPrototype();

        // Keyboard.open: stops the automatic opening (never, excluded apps)
        this.wrap(kbProto, M.open, original => function (...args) {
            if (self._blocked(this))
                return undefined;
            return original.apply(this, args);
        });
        // gestureActivate: the swipe from the edge is a manual opening
        this.wrap(kbProto, M.gestureActivate, original => function (...args) {
            return self._asManual(() => original.apply(this, args));
        });

        // _setupKeyboard (optional): keyboard created on the unlock screen with the field already focused
        if (typeof kbProto?.[M.setupKeyboard] === 'function') {
            this.wrap(kbProto, M.setupKeyboard, original => function (...args) {
                const result = original.apply(this, args);
                self.safe(() => self._openIfFocused(this));
                return result;
            });
        }

        this._seat = this.safe(() => global.stage.context.get_backend().get_default_seat()) ?? null;

        // KeyboardManager's Gio.Settings instance: always, button, unlock screen
        this._a11ySettings = priv.managerA11ySettings(Main.keyboard);
        if (this._a11ySettings) {
            this.wrap(this._a11ySettings, 'get_boolean', original => function (key) {
                if (key === SHOW_KEYBOARD && self._forceEnabled())
                    return true;
                return original.call(this, key);
            });
        }

        Main.keyboard.connectObject('visibility-changed', () => this._onVisibilityChanged(), this);
        this._settings.connectObject(
            'changed::show-mode', () => this._requestSync(),
            'changed::panel-button', () => this._updateButton(),
            this);
        Main.sessionMode.connectObject('updated', () => {
            this._updateButton();
            this._scheduleSync();        // lock and unlock: the unlock screen rule changes
        }, this);
        this._sync();
        this._updateButton();
    }

    disable() {
        this._settings.disconnectObject(this);
        Main.sessionMode.disconnectObject(this);
        Main.keyboard.disconnectObject(this);
        this._destroyButton();
        this._clearSyncTimer();
        this._clearOpenIdle();
        this._forced = false;
        this._pendingSync = false;
        this.unwrap();
        // InjectionManager puts the original back as a property of the instance: go back to the inherited method
        const a11y = this._a11ySettings;
        if (a11y && Object.hasOwn(a11y, 'get_boolean') && a11y.get_boolean === Object.getPrototypeOf(a11y).get_boolean)
            delete a11y.get_boolean;
        this._a11ySettings = null;
        this._seat = null;
        this._sync();                    // without always: the keyboard depends on touch mode again
    }

    _forceEnabled() {
        return this._forced || this._settings.get_string('show-mode') === 'always' || this._lockedTouch();
    }

    /** Unlock screen in touch mode (physical keyboard detached): the keyboard is needed for the password. */
    _lockedTouch() {
        return !!(Main.sessionMode.isLocked && this._seat?.get_touch_mode());
    }

    /**
     * Keyboard just created on the unlock screen with a text field already focused: upstream only opens it when the
     * focus changes, which will not happen any more. Inside the constructor the keyboard is not
     * Main.keyboard._keyboard yet: wait for an idle, then open it as _onKeyFocusChanged does.
     */
    _openIfFocused(kb) {
        if (!Main.sessionMode.isLocked || !(global.stage.key_focus instanceof Clutter.Text))
            return;
        this._clearOpenIdle();
        this._openIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._openIdleId = 0;
            this.safe(() => {
                if (Main.keyboard.keyboardActor === kb && Main.sessionMode.isLocked &&
                    global.stage.key_focus instanceof Clutter.Text && !priv.keyboardVisible(kb))
                    kb.open(Main.layoutManager.focusIndex);
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearOpenIdle() {
        if (this._openIdleId) {
            GLib.source_remove(this._openIdleId);
            this._openIdleId = 0;
        }
    }

    _asManual(fn) {
        this._manual++;
        try {
            return fn();
        } finally {
            this._manual--;
        }
    }

    /** The opening must be stopped: automatic, outside the unlock screen, with never or an excluded app. */
    _blocked(kb) {
        return this.safe(() => {
            if (this._manual || priv.keyboardVisible(kb) || Main.sessionMode.isLocked)
                return false;
            if (this._settings.get_string('show-mode') === 'never')
                return true;
            return this._focusAppBlocked();
        }) ?? false;
    }

    /** The focused app is an excluded one and the field belongs to it (not to the shell, like the search). */
    _focusAppBlocked() {
        const blocked = this._settings.get_strv('blocked-apps');
        if (!blocked.length || global.stage.key_focus instanceof Clutter.Text)
            return false;
        const app = Shell.WindowTracker.get_default().focus_app;
        return !!app && blocked.includes(app.get_id());
    }

    /** Has the keyboard created or destroyed following the current rules. */
    _sync() {
        this.safe(() => priv.syncEnabled(Main.keyboard));
    }

    /** Applies the rules at once, or on closing if the keyboard is open. */
    _requestSync() {
        if (Main.keyboard.visible)
            this._pendingSync = true;
        else
            this._sync();
    }

    /**
     * Applies the rules after a session change. On unlock the keyboard used for the password may still be closing: as
     * for the button, wait for the end of the animation.
     */
    _scheduleSync() {
        // if the keyboard opens before the timer, the rule is applied on closing (_onVisibilityChanged)
        this._pendingSync = true;
        if (Main.keyboard.visible)
            return;
        this._clearSyncTimer();
        this._syncId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SYNC_DELAY_MS, () => {
            this._syncId = 0;
            if (!Main.keyboard.visible) {
                this._pendingSync = false;
                this._sync();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _onVisibilityChanged() {
        this._updateButtonState();
        if (Main.keyboard.visible) {
            this._clearSyncTimer();
            return;
        }
        if (!this._forced && !this._pendingSync)
            return;
        // this is inside _animateHide: wait for the end of the animation
        this._clearSyncTimer();
        this._syncId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SYNC_DELAY_MS, () => {
            this._syncId = 0;
            if (!Main.keyboard.visible) {
                this._forced = false;    // closed: back to the upstream rule (touch mode)
                this._pendingSync = false;
                this._sync();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearSyncTimer() {
        if (this._syncId) {
            GLib.source_remove(this._syncId);
            this._syncId = 0;
        }
    }

    _toggle() {
        this.safe(() => {
            if (Main.keyboard.visible) {
                Main.keyboard.close();
                return;
            }
            if (!Main.keyboard.keyboardActor) {
                this._forced = true;
                this._sync();
            }
            const monitor = Main.layoutManager.focusIndex >= 0
                ? Main.layoutManager.focusIndex : Main.layoutManager.primaryIndex;
            this._asManual(() => Main.keyboard.open(monitor));
        });
    }

    _updateButton() {
        const show = this._settings.get_boolean('panel-button') && !Main.sessionMode.isLocked;
        if (show && !this._button)
            this._createButton();
        else if (!show && this._button)
            this._destroyButton();
    }

    _createButton() {
        this.safe(() => {
            this._button = createPanelButton(() => this._toggle());
            this._updateButtonState();
        });
    }

    _destroyButton() {
        this._button?.destroy();
        this._button = null;
    }

    _updateButtonState() {
        if (!this._button)
            return;
        if (Main.keyboard.visible)
            this._button.add_style_pseudo_class('checked');
        else
            this._button.remove_style_pseudo_class('checked');
    }
}
