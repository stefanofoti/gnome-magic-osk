// SPDX-License-Identifier: GPL-3.0-or-later
// Numeric fields open the symbol page (numeric-symbols key).
//
// In number, phone, digit and PIN fields the keyboard starts from the `opt` level, which has the keypad. The page is
// set only when the field becomes numeric and when the keyboard opens: the user can go to the letters and stay there.
// - a change of purpose goes through _updateKeys (purpose-changed), which goes back to `default`: the wrap sets `opt`
//   after it, and nothing is needed when leaving the field;
// - PIN fields only differ in the hints, which change without _updateKeys: notify::content-hints of Main.inputMethod
//   is followed, and leaving the field goes back to `default`.
// Only for layouts with a `caps` and an `opt` level (those of the extension): with the single layout off, GNOME has
// its own layouts for these fields.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {M, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {isNumericField} from './numeric-field.js';

export class NumericPage extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'numeric page');
        this._numeric = false;           // the last field seen was numeric
    }

    enable() {
        const proto = keyboardPrototype();
        const self = this;
        this.wrap(proto, M.updateKeys, original => function (...args) {
            const result = original.apply(this, args);
            self.safe(() => {
                self._numeric = isNumericField();
                if (self._numeric)
                    self._show(this);
            });
            return result;
        });
        this.wrap(proto, M.open, original => function (...args) {
            const wasOpen = priv.keyboardVisible(this);
            const result = original.apply(this, args);
            if (!wasOpen && isNumericField())
                self.safe(() => self._show(this));
            return result;
        });
        this._numeric = isNumericField();
        Main.inputMethod.connectObject('notify::content-hints', () => this.safe(() => this._onHints()), this);
    }

    disable() {
        Main.inputMethod.disconnectObject(this);
        this.unwrap();
    }

    _onHints() {
        const numeric = isNumericField();
        if (numeric === this._numeric)
            return;
        this._numeric = numeric;
        const kb = currentKeyboard();
        if (numeric)
            this._show(kb);
        else if (this._applies(kb) && priv.levelName(kb) === 'opt')
            priv.setActiveLevel(kb, 'default');
    }

    _applies(kb) {
        return priv.alive(kb) && this._settings.get_boolean('numeric-symbols') &&
            priv.hasLevel(kb, 'caps') && priv.hasLevel(kb, 'opt');
    }

    _show(kb) {
        if (this._applies(kb))
            priv.setActiveLevel(kb, 'opt');
    }
}
