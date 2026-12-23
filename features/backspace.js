// SPDX-License-Identifier: GPL-3.0-or-later
// ⌫ deletes the selection.
//
// Upstream ⌫ is not a key: toggleDelete asks the app to delete some characters around the cursor (delete_surrounding),
// computed from the last text, cursor and selection that the app reported. Many apps do not report a selection, or
// report it wrong: GTK 4 says nothing after Ctrl+A, GTK 3 gives the cursor without the selection, and a selection
// longer than 4000 bytes does not fit in the Wayland protocol. ⌫ then deletes nothing (cursor at the start) or a
// single character, and the text stays selected.
// Here the first deletion of every press is a real BackSpace: the app knows its own selection. With ⌫ held, upstream
// goes on from there after HOLD_DELAY_MS (characters, then whole words). It waits while the app still reports a
// selection: BackSpace has removed it, so the text is old and upstream would delete as many characters again.
// ⌫ with a modifier is handled by modifiers.js, whose wrap is outside this one. The key is sent with the methods found
// before those wraps, so an uppercase level does not turn it into Shift+BackSpace.
// GNOME 50 calls toggleDelete(true) again on release after a long press: like upstream, it is ignored.

import GLib from 'gi://GLib';
import {M, controllerPrototype, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {KEYVAL} from './keyvals.js';

const HOLD_DELAY_MS = 150;

export class Backspace extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'backspace');
        this._ctrlProto = null;
        this._pressed = null;            // controller whose ⌫ is pressed
        this._holdId = 0;
    }

    enable() {
        const self = this;
        // keyboard created after enable(): this feature comes before modifiers.js, so its wraps stay the inner ones
        this.wrap(keyboardPrototype(), M.setActiveLevel, original => function (...args) {
            const result = original.apply(this, args);
            if (priv.alive(this))
                self.safe(() => self._hookController(this));
            return result;
        });
        this._hookController(currentKeyboard());
    }

    disable() {
        this._forget();
        this.unwrap();
        this._ctrlProto = null;
    }

    _hookController(kb) {
        if (this._ctrlProto || !kb)
            return;
        const proto = controllerPrototype(kb);
        if (!proto)
            return;
        this._ctrlProto = proto;
        const self = this;
        const {keyvalPress, keyvalRelease} = proto;
        this.wrap(proto, M.toggleDelete, original => function (enabled) {
            if (!enabled) {
                self._forget();
                return original.call(this, false);
            }
            if (self._pressed === this)
                return undefined;
            self._forget();
            self._pressed = this;
            keyvalPress.call(this, KEYVAL.BackSpace);
            keyvalRelease.call(this, KEYVAL.BackSpace);
            self._holdId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOLD_DELAY_MS, () => {
                if (priv.hasSelection())
                    return GLib.SOURCE_CONTINUE;
                self._holdId = 0;
                self.safe(() => original.call(this, true));
                return GLib.SOURCE_REMOVE;
            });
            return undefined;
        });
        this.wrap(proto, M.controllerDestroy, original => function (...args) {
            if (self._pressed === this)
                self._forget();
            return original.apply(this, args);
        });
    }

    _forget() {
        this._pressed = null;
        if (this._holdId) {
            GLib.source_remove(this._holdId);
            this._holdId = 0;
        }
    }
}
