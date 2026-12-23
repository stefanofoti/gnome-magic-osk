// SPDX-License-Identifier: GPL-3.0-or-later
// Caps Lock and locked levels.
//
// The `caps` level of the layout (uppercase letters, unchanged digits) is reached with a levelSwitch and stays
// active by itself: upstream does not use the `mode` field of the levels. Two things are left to do:
// - visual state: while `caps` is active the Caps Lock key (osk-caps-lock-symbolic icon, not a Shift key) has the
//   latched style; upstream gives it no state;
// - _updateLevelFromHints: after every key and whenever the hints of the app change (auto-capitalization, all
//   lowercase/uppercase) upstream switches the keyboard to `shift` or `default`, leaving `caps` and the symbols
//   too. Here `caps`, `opt` and `opt+shift` stay until changed by hand; `shift` still goes back to lowercase
//   after a letter.
// Only applies to layouts with a `caps` level (those of the extension): with the system layouts (fixed-layout
// off) the behaviour is the upstream one.
// Performance: _setActiveLevel may be called several times per key. Only the Caps Lock keys of the `caps` page can
// be latched (nobody touches the others), so only that page is looked at, and its keys are searched once per build
// (pages are recreated with the keys).

import {M, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';

const CAPS_LEVEL = 'caps';
const LOCKED_LEVELS = [CAPS_LEVEL, 'opt', 'opt+shift'];

export class CapsLock extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'caps lock');
        this._capsKeys = new WeakMap();  // `caps` page → its Caps Lock keys
    }

    enable() {
        const proto = keyboardPrototype();
        const self = this;

        this.wrap(proto, M.updateLevelFromHints, original => function (...args) {
            if (priv.alive(this) && self.safe(() => self._keepLevel(this), false))
                return undefined;
            return original.apply(this, args);
        });

        this.wrap(proto, M.setActiveLevel, original => function (...args) {
            const result = original.apply(this, args);
            if (priv.alive(this))        // not keyboards already destroyed
                self.safe(() => self._applyHighlight(this, true));
            return result;
        });

        const kb = currentKeyboard();
        if (kb)
            this.safe(() => this._applyHighlight(kb, true));
    }

    disable() {
        this.unwrap();
        const kb = currentKeyboard();
        if (kb)
            this.safe(() => this._applyHighlight(kb, false));
    }

    /** The current level must not be changed by the hints of the app. */
    _keepLevel(kb) {
        if (!priv.hasLevel(kb, CAPS_LEVEL))
            return false;
        return LOCKED_LEVELS.includes(priv.levelName(kb));
    }

    /** Caps Lock keys of the `caps` page, latched while it is the active one. */
    _applyHighlight(kb, enabled) {
        const caps = priv.layer(kb, CAPS_LEVEL);
        if (!caps)
            return;
        let keys = this._capsKeys.get(caps);
        if (!keys) {
            keys = priv.capsLockKeys(caps);
            this._capsKeys.set(caps, keys);
        }
        const on = enabled && priv.currentPage(kb) === caps;
        for (const key of keys)
            key.setLatched(on);          // St does nothing if the state is the same
    }
}
