// SPDX-License-Identifier: GPL-3.0-or-later
// Repetition of held keys.
//
// Upstream a long press on arrows, Delete and space does nothing: once the gesture is recognized the key does not emit
// clicked. Here, with key-repeat on, at the long-press signal the key is pressed on the virtual device and stays
// pressed: the shell repeats it like the physical one, with the delay and rate of the system keyboard. It is released
// when the gesture ends (end: finger lifted; cancel: finger moved beyond the threshold), when the keyboard closes and
// in disable(). Then the level is updated as after a keyval key (one-shot Shift goes back to default).
// It goes through controller.keyvalPress/keyvalRelease, so active modifiers and Shift apply here too (modifiers.js):
// Shift+→ held extends the selection. ⌫ already repeats upstream (toggleDelete; see delete-fix.js).
// While the key is held _updateLevelFromHints does nothing: upstream calls it whenever the cursor moves
// (_onFocusPositionChanged), and from the shift level it would go back to default; the page would change, the gesture
// would be cancelled and Shift+→ would stop at the first character. The level is updated on release.
// GNOME 50 (timer-based long press, hooks.longPressMode): after long-press lifting the finger reaches Key._release,
// which would also emit the key once more. For the held key, the wrap of Key._release clears _pressed (upstream then
// emits neither keyval nor commit) and then releases the key.

import Clutter from 'gi://Clutter';
import {M, currentKeyboard, keyPrototype, keyboardPrototype, longPressMode, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {KEYVAL} from './keyvals.js';

// arrows and Delete; space is a text key and is recognized from its label
const REPEAT_KEYVALS = new Set([KEYVAL.Left, KEYVAL.Up, KEYVAL.Right, KEYVAL.Down, KEYVAL.Delete]);

export class Repeat extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'key repeat');
        this._gestures = new Map();      // key → long-press gesture
        this._held = null;               // {kb, controller, keyval, key}
        this._keyProto = null;           // GNOME 50: Key prototype with _release wrapped
    }

    enable() {
        const proto = keyboardPrototype();
        const self = this;
        this.wrap(proto, M.updateLayout, original => function (...args) {
            self.safe(() => self._release());
            const result = original.apply(this, args);
            self.safe(() => self._connectKeys(this));
            return result;
        });
        this.wrap(proto, M.updateLevelFromHints, original => function (...args) {
            if (self._held?.kb === this)
                return undefined;
            return original.apply(this, args);
        });
        this.wrap(proto, M.close, original => function (...args) {
            self.safe(() => self._release());
            return original.apply(this, args);
        });
        this.safe(() => this._connectKeys(currentKeyboard()));
    }

    disable() {
        this.safe(() => this._release());
        this._disconnectKeys();
        this.unwrap();
        this._keyProto = null;
    }

    /** GNOME 50: wrap of Key._release (once, from the first key). */
    _hookKeyRelease(kb) {
        const proto = keyPrototype(kb);
        if (this._keyProto || !proto)
            return;
        const self = this;
        if (this.wrap(proto, M.keyRelease, original => function (...args) {
            const held = self._held?.key === this;
            if (held)
                self.safe(() => priv.clearPressed(this));
            const result = original.apply(this, args);
            if (held)
                self.safe(() => self._release());
            return result;
        }))
            this._keyProto = proto;
    }

    _repeatKeyval(key) {
        const keyval = priv.keyKeyval(key);
        if (REPEAT_KEYVALS.has(keyval))
            return keyval;
        return !keyval && priv.keyButton(key)?.get_label() === ' ' ? KEYVAL.space : 0;
    }

    _connectKeys(kb) {
        this._disconnectKeys();
        if (!kb)
            return;
        for (const [, , keys] of priv.levels(kb)) {
            for (const key of keys) {
                const keyval = this._repeatKeyval(key);
                const mode = keyval ? longPressMode(key) : null;
                if (mode === 'timer') {           // GNOME 50: the release goes through the wrap of Key._release
                    this._hookKeyRelease(kb);
                    key.connectObject('long-press', () => this.safe(() => this._press(kb, keyval, key)),
                        'destroy', () => {
                            key.disconnectObject(this);
                            this._forget(key);
                        }, this);
                    this._gestures.set(key, null);
                    continue;
                }
                const gesture = mode === 'gesture' ? priv.longPress(key, Clutter.LongPressGesture) : null;
                if (!gesture)
                    continue;
                key.connectObject('long-press', () => this.safe(() => this._press(kb, keyval, key)), this);
                gesture.connectObject(
                    'end', () => this.safe(() => this._release()),
                    'cancel', () => this.safe(() => this._release()), this);
                key.connectObject('destroy', () => {
                    key.disconnectObject(this);
                    gesture?.disconnectObject(this);
                    this._forget(key);
                }, this);
                this._gestures.set(key, gesture);
            }
        }
    }

    /** Key destroyed: if it was held there is nothing left to release (the keyboard is gone). */
    _forget(key) {
        if (this._held?.key === key)
            this._held = null;
        this._gestures.delete(key);
    }

    _disconnectKeys() {
        for (const [key, gesture] of this._gestures) {
            key.disconnectObject(this);
            gesture?.disconnectObject(this);
        }
        this._gestures.clear();
    }

    _press(kb, keyval, key) {
        if (!this._settings.get_boolean('key-repeat'))
            return;
        this._release();
        const controller = priv.controller(kb);
        if (!controller)
            return;
        this._held = {kb, controller, keyval, key};
        controller.keyvalPress(keyval);
    }

    _release() {
        const held = this._held;
        if (!held)
            return;
        this._held = null;
        held.controller.keyvalRelease(held.keyval);
        priv.updateLevelFromHints(held.kb);
    }
}
