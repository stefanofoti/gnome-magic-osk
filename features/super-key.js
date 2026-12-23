// SPDX-License-Identifier: GPL-3.0-or-later
// Super key.
//
// Upstream Super is a modifier like Ctrl: a tap latches it for the next key. Here, with super-tap-overview on:
// - tap: Super_L is sent pressed and released, like the physical key alone (the shell opens or closes the overview;
//   on the lock screen nothing happens). If Super was already latched, the tap only turns it off;
// - long press: Super is latched as a modifier for the next key (Super+a, Super+L…). Once the long press is
//   recognized the key does not emit clicked, so latching is done directly from the long-press signal.
// GNOME 50 (timer-based long press): after long-press the release still emits released, which would reach
// _toggleModifier and turn off the Super just latched; that tap is ignored.
// The tap reaches Keyboard._toggleModifier from the released signal of the key; the wrap intercepts it only for Super.
// Super keys are connected again after every _updateLayout, which recreates the keys.

import Clutter from 'gi://Clutter';
import {M, currentKeyboard, keyboardPrototype, longPressMode, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {SUPER_KEYVALS, toKeyval} from './keyvals.js';

export class SuperKey extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'Super key');
        this._keys = new Set();
        this._skipToggle = null;         // GNOME 50: keyval of the release to ignore after long-press
    }

    enable() {
        const proto = keyboardPrototype();
        const self = this;
        this.wrap(proto, M.toggleModifier, original => function (keyval) {
            if (!self._enabled() || !SUPER_KEYVALS.has(toKeyval(keyval)))
                return original.call(this, keyval);
            if (self._skipToggle === keyval) {       // release after the long press (50)
                self._skipToggle = null;
                return undefined;
            }
            const active = priv.modifiers(this).some(m => toKeyval(m) === toKeyval(keyval));
            if (active)
                return original.call(this, keyval);      // latched: the tap turns it off
            self.safe(() => self._sendSuper(this));
            return undefined;
        });
        this.wrap(proto, M.updateLayout, original => function (...args) {
            const result = original.apply(this, args);
            self.safe(() => self._connectKeys(this));
            return result;
        });
        this.safe(() => this._connectKeys(currentKeyboard()));
    }

    disable() {
        this._disconnectKeys();
        this.unwrap();
    }

    _enabled() {
        return this._settings.get_boolean('super-tap-overview');
    }

    /** Super_L pressed and released on the virtual device: the shell handles it like the physical key. */
    _sendSuper(kb) {
        const controller = priv.controller(kb);
        if (!controller)
            return;
        controller.keyvalPress(Clutter.KEY_Super_L);
        controller.keyvalRelease(Clutter.KEY_Super_L);
    }

    _connectKeys(kb) {
        this._disconnectKeys();
        if (!kb)
            return;
        for (const [keyval, keys] of priv.modifierKeyEntries(kb)) {
            if (!SUPER_KEYVALS.has(toKeyval(keyval)))
                continue;
            for (const key of keys) {
                const timer = longPressMode(key) === 'timer';
                key.connectObject('long-press', () => this.safe(() => {
                    if (!this._enabled())
                        return;
                    if (timer)
                        this._skipToggle = keyval;
                    if (!priv.modifiers(kb).includes(keyval))
                        priv.setModifierEnabled(kb, keyval, true);
                }), 'destroy', () => this._keys.delete(key), this);
                // 50: if the release does not arrive (Key.cancel), the next tap must not be ignored
                if (timer)
                    key.connectObject('pressed', () => {
                        this._skipToggle = null;
                    }, this);
                this._keys.add(key);
            }
        }
    }

    _disconnectKeys() {
        for (const key of this._keys)
            key.disconnectObject(this);
        this._keys.clear();
    }
}
