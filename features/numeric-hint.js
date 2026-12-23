// SPDX-License-Identifier: GPL-3.0-or-later
// Numeric hint (numeric-hint key).
//
// In number, phone, digit and PIN fields the digit keys use the accent colour, without changing layout. This applies
// to every key whose label is a single digit: the number row in the letter levels and the keypad of ?123.
// Upstream recreates the keys whenever the purpose changes (purpose-changed → _updateKeys → _updateLayout): the
// classes are put back after every _updateLayout.
// The hints change without recreating the keys (PIN fields, see numeric-field.js), and with the single layout the purpose
// does too: notify::content-hints and notify::content-purpose of Main.inputMethod are followed.
// Performance: two notifications arrive at every focus change. Digit keys are searched once per build, and the
// classes only change when the state does (digits highlighted or not).

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {M, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {isNumericField} from './numeric-field.js';

const CLASS = 'gnome-magic-osk-numeric';

export class NumericHint extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'numeric hint');
        this._styled = new Set();
        this._enabled = false;           // numeric-hint
        this._digits = null;             // [keyboard, digit buttons] of the last build
    }

    enable() {
        const proto = keyboardPrototype();
        const self = this;
        this.wrap(proto, M.updateLayout, original => function (...args) {
            const result = original.apply(this, args);
            self.safe(() => self._apply(this, true));      // new keys
            return result;
        });
        const refresh = () => this.safe(() => this._apply(currentKeyboard()));
        this._enabled = this._settings.get_boolean('numeric-hint');
        this._settings.connectObject('changed::numeric-hint', () => {
            this._enabled = this._settings.get_boolean('numeric-hint');
            refresh();
        }, this);
        Main.inputMethod.connectObject(
            'notify::content-hints', refresh,
            'notify::content-purpose', refresh,
            this);
        refresh();
    }

    disable() {
        this._settings.disconnectObject(this);
        Main.inputMethod.disconnectObject(this);
        this.unwrap();
        this.safe(() => this._clear());
        this._digits = null;
    }

    /** rebuilt: the keys have just been recreated (the digits must be searched again). */
    _apply(kb, rebuilt = false) {
        if (rebuilt || this._digits?.[0] !== kb)
            this._digits = null;
        const on = !!kb && this._enabled && isNumericField();
        if (!rebuilt && on === (this._styled.size > 0) && (!on || this._digits))
            return;                      // nothing to change
        this._clear();
        if (!on)
            return;
        this._digits ??= [kb, this._findDigits(kb)];
        for (const button of this._digits[1]) {
            button.add_style_class_name(CLASS);
            this._styled.add(button);
            button.connectObject('destroy', () => this._styled.delete(button), this);
        }
    }

    _findDigits(kb) {
        const buttons = [];
        for (const [, , keys] of priv.levels(kb)) {
            for (const key of keys) {
                const button = priv.keyButton(key);
                if (button && !priv.hasIcon(key) && /^\d$/.test(button.get_label() ?? ''))
                    buttons.push(button);
            }
        }
        return buttons;
    }

    _clear() {
        for (const button of this._styled) {
            button.disconnectObject(this);
            button.remove_style_class_name(CLASS);
        }
        this._styled.clear();
    }
}
