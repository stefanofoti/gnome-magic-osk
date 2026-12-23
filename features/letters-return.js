// SPDX-License-Identifier: GPL-3.0-or-later
// Back to the letters after a symbol (symbols-return key).
//
// The symbol pages stay active until changed by hand (caps-lock.js). Here a space right after a symbol goes back to the
// letters: `?`, space and the next word, without a tap on ABC. Not after a digit has been typed on these pages, so
// "10 + 5" can be typed without leaving them, and not in numeric fields.
// commit of the KeyboardController prototype (not exported: reached from an instance) sees the characters. Only two
// flags are kept, never the text; in passwords and PINs and while the screen is locked not even those, so there the
// page does not change. Only for layouts with a `caps` level (those of the extension).

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {M, controllerPrototype, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {isNumericField} from './numeric-field.js';
import {isPrivateField} from './private-field.js';

const SYMBOL_LEVELS = new Set(['opt', 'opt+shift']);

export class LettersReturn extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'back to the letters');
        this._ctrlProto = null;
        this._reset();
    }

    enable() {
        const self = this;
        this.wrap(keyboardPrototype(), M.setActiveLevel, original => function (...args) {
            const result = original.apply(this, args);
            self.safe(() => {
                if (!priv.alive(this))           // a destroyed keyboard must not reset the flags
                    return;
                self._hookController(this);      // keyboard created after enable()
                if (!SYMBOL_LEVELS.has(priv.levelName(this)))
                    self._reset();
            });
            return result;
        });
        this._hookController(currentKeyboard());
    }

    disable() {
        this.unwrap();
        this._ctrlProto = null;
        this._reset();
    }

    _reset() {
        this._symbol = false;            // the last character is a symbol
        this._digit = false;             // a digit has been typed since the symbols were opened
    }

    _hookController(kb) {
        if (this._ctrlProto || !kb)
            return;
        const proto = controllerPrototype(kb);
        if (!proto)
            return;
        this._ctrlProto = proto;
        const self = this;
        this.wrap(proto, M.commit, original => function (str, modifiers, ...args) {
            const leave = !(modifiers?.size > 0) && self.safe(() => self._typed(this, str), false);
            const result = original.call(this, str, modifiers, ...args);
            if (leave)
                self.safe(() => priv.setActiveLevel(currentKeyboard(), 'default'));
            return result;
        });
    }

    /** Takes note of the character; true if the keyboard must go back to the letters. */
    _typed(controller, str) {
        const kb = currentKeyboard();
        if (!kb || priv.controller(kb) !== controller || !SYMBOL_LEVELS.has(priv.levelName(kb)))
            return false;
        if (Main.sessionMode.isLocked || isPrivateField(kb)) {
            this._reset();
            return false;
        }
        const leave = str === ' ' && this._symbol && !this._digit;
        this._digit ||= /^[0-9]$/.test(str);
        this._symbol = !/^[0-9\s]$/.test(str);
        return leave && this._settings.get_boolean('symbols-return') && priv.hasLevel(kb, 'caps') && !isNumericField();
    }
}
