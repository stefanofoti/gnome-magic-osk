// SPDX-License-Identifier: GPL-3.0-or-later
// Modifier lock with a double tap.
//
// Upstream a tap on Ctrl/Alt turns it on for the next key and a second tap turns it off. Here, with
// modifier-lock-on-double-tap on, a second tap within LOCK_MS of the first locks it: it stays on after the keys until
// it is tapped again. It is shown with the upstream latched style plus the gnome-magic-osk-locked class
// (stylesheet.css).
// - _toggleModifier: decides on, locked and unlocked;
// - _disableAllModifiers: upstream (after commit) and modifiers.js (after keyval keys) turn everything off;
//   locked modifiers are turned on again at once;
// - close and _updateLayout (which clears the modifiers): the locks are removed.
// A tap on Super does not get here when super-tap-overview is on (super-key.js, outer wrap).

import GLib from 'gi://GLib';
import {M, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {SHIFT_KEYVALS, toKeyval} from './keyvals.js';

const LOCK_MS = 400;
const LOCKED = 'gnome-magic-osk-locked';

export class ModifierLock extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'modifier lock');
        this._locked = new Map();        // numeric keyval → keyval as in the JSON
        this._lastOn = new Map();        // numeric keyval → time it was turned on (µs)
    }

    enable() {
        const proto = keyboardPrototype();
        const self = this;
        this.wrap(proto, M.toggleModifier, original => function (keyval) {
            const handled = self.safe(() => self._toggle(this, keyval), false);
            if (handled)
                return undefined;
            const result = original.call(this, keyval);
            self.safe(() => {
                if (priv.modifiers(this).includes(keyval))
                    self._lastOn.set(toKeyval(keyval), GLib.get_monotonic_time());
            });
            return result;
        });
        this.wrap(proto, M.disableAllModifiers, original => function (...args) {
            const result = original.apply(this, args);
            self.safe(() => {
                for (const raw of self._locked.values()) {
                    if (priv.hasModifierKey(this, raw))
                        priv.setModifierEnabled(this, raw, true);
                }
            });
            return result;
        });
        this.wrap(proto, M.close, original => function (...args) {
            self.safe(() => self._unlockAll(this));
            return original.apply(this, args);
        });
        // _updateKeys: with the single layout it does not rebuild (fixed-layout.js, inner wrap) and does not go
        // through _updateLayout, but when the field or the language changes the locks must go all the same
        for (const name of [M.updateKeys, M.updateLayout]) {
            this.wrap(proto, name, original => function (...args) {
                self.safe(() => self._unlockAll(this));
                return original.apply(this, args);
            });
        }
        this._settings.connectObject('changed::modifier-lock-on-double-tap', () => {
            if (!this._enabled())
                this.safe(() => this._unlockAll(currentKeyboard()));
        }, this);
    }

    disable() {
        this._settings.disconnectObject(this);
        const kb = currentKeyboard();
        this.unwrap();
        this.safe(() => {
            const wasLocked = this._locked.size > 0;
            this._unlockAll(kb);
            if (wasLocked)
                priv.disableAllModifiers(kb);
        });
        this._lastOn.clear();
    }

    _enabled() {
        return this._settings.get_boolean('modifier-lock-on-double-tap');
    }

    /** true if the tap was handled here (lock), false if it goes to upstream. */
    _toggle(kb, keyval) {
        const kv = toKeyval(keyval);
        if (this._locked.has(kv)) {          // third tap: unlock, then upstream turns it off
            this._locked.delete(kv);
            this._setStyle(kb, keyval, false);
            return false;
        }
        if (!this._enabled() || SHIFT_KEYVALS.has(kv))
            return false;
        const active = priv.modifiers(kb).includes(keyval);
        const elapsed = (GLib.get_monotonic_time() - (this._lastOn.get(kv) ?? 0)) / 1000;
        if (!active || elapsed > LOCK_MS)
            return false;
        this._locked.set(kv, keyval);        // second tap in quick succession: stays on
        this._setStyle(kb, keyval, true);
        return true;
    }

    _unlockAll(kb) {
        for (const raw of this._locked.values())
            this._setStyle(kb, raw, false);
        this._locked.clear();
    }

    _setStyle(kb, keyval, locked) {
        for (const [raw, keys] of priv.modifierKeyEntries(kb)) {
            if (toKeyval(raw) !== toKeyval(keyval))
                continue;
            for (const key of keys) {
                const button = priv.keyButton(key);
                if (locked)
                    button?.add_style_class_name(LOCKED);
                else
                    button?.remove_style_class_name(LOCKED);
            }
        }
    }
}
