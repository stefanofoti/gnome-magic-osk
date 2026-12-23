// SPDX-License-Identifier: GPL-3.0-or-later
// Modifiers.
//
// Upstream Ctrl, Alt and Super only apply to character keys: commit(str, modifiers) presses them around the
// character, then the keyboard turns them off. Keyval keys (Tab, Esc, arrows, F1-F12, Del…) call
// keyvalPress/keyvalRelease without modifiers instead, and ⌫ deletes with delete_surrounding, without key events.
// Here, on the KeyboardController prototype (not exported: reached from an instance):
// - keyvalPress/keyvalRelease: active modifiers are pressed before the key and released after it, then turned off
//   (they apply to one key only);
// - commit: re-entrancy counter; the upstream branch with modifiers is synchronous and already calls keyvalPress for
//   the modifiers and the characters, so nothing is added inside commit (nothing is sent twice);
// - toggleDelete: with an active modifier ⌫ is a real BackSpace with the modifiers (Ctrl+⌫ deletes the word). The key
//   stays pressed from toggleDelete(true) to toggleDelete(false), like the upstream branch without an input method:
//   with a long press it repeats like the physical key.
// On the Keyboard prototype:
// - _setActiveLevel: upstream turns the modifiers off at every level change; here they stay on, so that
//   Ctrl → ?123 → F5 sends Ctrl+F5. A level change does not count as a key;
// - _setLatched: tells the Shift chosen by the user from the automatic one (see below);
// - close: a key left pressed (Ctrl+⌫ held) is released; upstream already turns the modifiers off.
// Shift: upstream it is only a level change. In the `shift` and `opt+shift` levels, if the user chose them with the
// Shift key, keyval keys are sent with Shift
// (Shift+arrows selects, Ctrl+Shift+Tab); then upstream goes back to `default` (_updateLevelFromHints), unless Shift
// is locked with a long press, which allows extending the selection. Upstream never leaves `opt+shift`: after a keyval
// key sent with Shift the level goes back to `opt`. This does not apply to the `caps` level (as on a physical
// keyboard) nor to ⌫, nor to a `shift` set by auto-capitalization: after "Hello." Enter must not become Shift+Enter.
// The two are told apart by _setLatched, which upstream calls after the level change only for a tap or a long press on
// Shift. The characters of commit() never get Shift from here, even when the input method falls back to
// key events.
// The page must have a Shift key (levelSwitch with the osk-shift-symbolic icon): upstream calls _setLatched for every
// levelSwitch, and the key of the built-in layouts that opens the F1-F12 page is not a Shift.
// Those layouts have Shift as a modifier in the symbol pages instead (action `modifier`): it applies to special keys
// like Ctrl and Alt. Alone it is not applied to characters, and it does not follow the user to the letters, where
// Shift is a level and the modifier would be invisible.
// Ctrl+Alt+F1…F12 is never sent: Alt is removed (it would switch virtual terminal, see below).
// A key still pressed when the keyboard is destroyed is released while the virtual device exists.
// disable() releases the pressed keys and turns the modifiers off.

import Clutter from 'gi://Clutter';
import {LOG, M, controllerPrototype, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {ALT_KEYVALS, CTRL_KEYVALS, KEYVAL, SHIFT_KEYVALS, isFunctionKey, isModifierKeyval, toKeyval} from './keyvals.js';

const CONTROLLER_METHODS = [M.keyvalPress, M.keyvalRelease, M.commit, M.toggleDelete, M.controllerDestroy];
const SHIFTED_LEVELS = new Set(['shift', 'opt+shift']);
const LETTER_LEVELS = new Set(['default', 'shift', 'caps']);
// Modifier keyvals are the strings of the JSON: compare them with toKeyval but pass them on unchanged.

export class Modifiers extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'modifiers');
        this._ctrlProto = null;
        this._depth = 0;                 // > 0 inside upstream commit() or inside our own key events
        this._held = null;               // {controller, keyval, mods}: key pressed, waiting for the release
        this._userShift = false;         // the uppercase level was chosen with the Shift key
        this._committing = new Map();    // keyvals of the characters of a commit() in progress → how many commits
    }

    enable() {
        const proto = keyboardPrototype();
        const self = this;

        this.wrap(proto, M.setActiveLevel, original => function (...args) {
            if (!priv.alive(this))                   // keyboard already destroyed: upstream only
                return original.apply(this, args);
            const kept = self.safe(() => priv.modifiers(this), []);
            const page = priv.currentPage(this);
            const result = original.apply(this, args);
            if (priv.currentPage(this) !== page)
                self._userShift = false;
            self.safe(() => {
                self._hookController(this);          // keyboard created after enable(): first _updateKeys
                self._restoreModifiers(this, kept);
            });
            return result;
        });
        this.wrap(proto, M.setLatched, original => function (...args) {
            const result = original.apply(this, args);
            if (priv.alive(this))
                self._userShift = self.safe(() => SHIFTED_LEVELS.has(priv.levelName(this)) &&
                    priv.shiftKeys(priv.currentPage(this)).length > 0, false);
            return result;
        });
        this.wrap(proto, M.close, original => function (...args) {
            const result = original.apply(this, args);
            self.safe(() => self._releaseHeld());
            return result;
        });
        this._hookController(currentKeyboard());
    }

    disable() {
        this.safe(() => this._releaseHeld());
        const kb = currentKeyboard();
        if (kb)
            this.safe(() => priv.disableAllModifiers(kb));
        this.unwrap();
        this._ctrlProto = null;
        this._depth = 0;
        this._userShift = false;
        this._committing.clear();
    }

    /** Modifiers saved before the level change: turned on again if upstream turned them off. */
    _restoreModifiers(kb, kept) {
        if (kept.length === 0)           // the case of nearly every key
            return;
        const active = new Set(priv.modifiers(kb));
        const letters = LETTER_LEVELS.has(priv.levelName(kb));
        for (const keyval of kept) {
            if (letters && SHIFT_KEYVALS.has(toKeyval(keyval)))
                continue;
            // after a layout rebuild the keys of the modifier may no longer exist
            if (!active.has(keyval) && priv.hasModifierKey(kb, keyval))
                priv.setModifierEnabled(kb, keyval, true);
        }
    }

    /** Hooks the KeyboardController prototype, reachable only when there is a keyboard. */
    _hookController(kb) {
        if (this._ctrlProto || !kb)
            return;
        const proto = controllerPrototype(kb);
        if (!proto)
            return;
        this._ctrlProto = proto;         // even if something is missing: do not try again at every level change
        const missing = CONTROLLER_METHODS.filter(m => typeof proto[m] !== 'function');
        if (missing.length) {
            console.warn(`${LOG} modifiers on keyval keys disabled: missing KeyboardController.${missing.join(', ')}`);
            return;
        }
        const self = this;

        // commit() is async: the branch with modifiers is synchronous (_depth), the input method one waits for
        // IBus and may fall back to keyvalPress later: those characters are recognized from _committing
        this.wrap(proto, M.commit, original => function (str, ...args) {
            const chars = [...String(str)].map(c => Clutter.unicode_to_keysym(c.codePointAt(0)));
            const done = () => self._countCommitting(chars, -1);
            self._countCommitting(chars, 1);
            if (args[0]?.size > 0 && [...args[0]].every(m => SHIFT_KEYVALS.has(toKeyval(m))))
                args[0] = undefined;         // Shift alone: a character is not sent as a key event because of it
            self._depth++;
            let result;
            try {
                result = original.call(this, str, ...args);
            } catch (e) {
                done();
                throw e;
            } finally {
                self._depth--;
            }
            if (result?.then)
                result.then(done, done);     // the rejection is left to whoever called commit
            else
                done();
            return result;
        });
        this.wrap(proto, M.keyvalPress, original => function (keyval) {
            const kv = toKeyval(keyval);
            const mods = self._depth || self._committing.has(kv) ? [] : self._activeModifiers(this, true);
            if (mods.length === 0 || isModifierKeyval(kv))
                return original.call(this, keyval);
            self._press(this, keyval, mods);
            return undefined;
        });
        this.wrap(proto, M.keyvalRelease, original => function (keyval) {
            const held = self._held;
            if (self._depth || held?.controller !== this || held.keyval !== keyval)
                return original.call(this, keyval);
            self._release();
            return undefined;
        });
        this.wrap(proto, M.toggleDelete, original => function (enabled) {
            const held = self._held;
            if (held?.controller === this && held.keyval === KEYVAL.BackSpace) {
                if (!enabled)                // key release (after a long press too)
                    self._release();
                return undefined;            // already pressed: the long press and then the release repeat it
            }
            const mods = enabled && !self._depth ? self._activeModifiers(this) : [];
            if (mods.length === 0)
                return original.call(this, enabled);
            self._press(this, KEYVAL.BackSpace, mods);
            return undefined;
        });
        this.wrap(proto, M.controllerDestroy, original => function (...args) {
            if (self._held?.controller === this)
                self.safe(() => self._releaseHeld());
            return original.apply(this, args);
        });
    }

    _countCommitting(keyvals, delta) {
        for (const k of keyvals) {
            const n = (this._committing.get(k) ?? 0) + delta;
            if (n > 0)
                this._committing.set(k, n);
            else
                this._committing.delete(k);
        }
    }

    /** Active modifiers of the keyboard using this controller; withShift: Shift too, if the user chose an uppercase level. */
    _activeModifiers(controller, withShift = false) {
        const kb = currentKeyboard();
        if (!kb || priv.controller(kb) !== controller)
            return [];
        const mods = priv.modifiers(kb);
        if (withShift && this._userShift && SHIFTED_LEVELS.has(priv.levelName(kb)))
            mods.push(KEYVAL.Shift_L);   // numeric: the others are the strings of the JSON
        return mods;
    }

    /**
     * Presses the modifiers and then the key. Inside _depth the wraps pass everything to the original, so the
     * methods of the controller are used (and can still be chained with other wraps).
     */
    _press(controller, keyval, mods) {
        this._releaseHeld();             // never two modified keys pressed together
        const has = set => mods.some(m => set.has(toKeyval(m)));
        if (isFunctionKey(keyval) && has(CTRL_KEYVALS) && has(ALT_KEYVALS)) {
            mods = mods.filter(m => !ALT_KEYVALS.has(toKeyval(m)));
            console.warn(`${LOG} Ctrl+Alt+function key blocked (it would switch virtual terminal): sent without Alt`);
        }
        this._held = {controller, keyval, mods};
        this._depth++;
        try {
            for (const m of mods)
                controller.keyvalPress(m);
            controller.keyvalPress(keyval);
        } finally {
            this._depth--;
        }
    }

    /** Releases the pressed key and its modifiers, then turns the modifiers off (they apply once). */
    _release() {
        const held = this._held;
        if (!held)
            return;
        this._held = null;
        this._depth++;
        try {
            held.controller.keyvalRelease(held.keyval);
            for (const m of [...held.mods].reverse())
                held.controller.keyvalRelease(m);
        } finally {
            this._depth--;
        }
        const kb = currentKeyboard();
        if (!kb || priv.controller(kb) !== held.controller)
            return;
        priv.disableAllModifiers(kb);
        if (held.mods.includes(KEYVAL.Shift_L) && priv.levelName(kb) === 'opt+shift' && !priv.latched(kb))
            priv.setActiveLevel(kb, 'opt');
    }

    _releaseHeld() {
        if (this._held)
            this._release();
    }
}
