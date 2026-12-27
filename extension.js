// SPDX-License-Identifier: GPL-3.0-or-later
// gnome-magic-osk: entry point. Checks the hooks and enables only the features that have all of theirs.

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {Hooks, LOG, M, keyboardPrototype} from './hooks.js';
import {checkHooks} from './hook-check.js';
import GLib from 'gi://GLib';
import {Geometry} from './features/geometry.js';
import {Completion} from './features/completion.js';
import {FixedLayout} from './features/fixed-layout.js';
import {Variants} from './features/variants.js';
import {Backspace} from './features/backspace.js';
import {Modifiers} from './features/modifiers.js';
import {DeleteFix} from './features/delete-fix.js';
import {CapsLock} from './features/caps-lock.js';
import {AutoCaps} from './features/auto-caps.js';
import {Style} from './features/style.js';
import {DestroyFix} from './features/destroy-fix.js';
import {ModifierLock} from './features/modifier-lock.js';
import {SuperKey} from './features/super-key.js';
import {Labels} from './features/labels.js';
import {Repeat} from './features/repeat.js';
import {LettersReturn} from './features/letters-return.js';
import {SpaceCursor} from './features/space-cursor.js';
import {NumericHint} from './features/numeric-hint.js';
import {NumericPage} from './features/numeric-page.js';
import {Visibility} from './features/visibility.js';
import {ChromeOskFix} from './features/chrome-osk-fix.js';

// feature → class, in activation order (deactivation goes the other way round)
const FEATURE_CLASSES = [
    ['geometry', Geometry],
    ['completion', Completion],
    ['fixedLayout', FixedLayout],
    ['variants', Variants],
    ['backspace', Backspace],        // before modifiers: ⌫ with a modifier must not reach it
    ['modifiers', Modifiers],
    ['deleteFix', DeleteFix],
    ['modifierLock', ModifierLock],
    ['superKey', SuperKey],          // after modifierLock: its _toggleModifier wrap is the outer one
    ['capsLock', CapsLock],
    ['autoCaps', AutoCaps],
    ['lettersReturn', LettersReturn],
    ['style', Style],
    ['labels', Labels],
    ['numericHint', NumericHint],
    ['numericPage', NumericPage],    // after fixedLayout: its _updateKeys wrap goes back to the letters
    ['repeat', Repeat],
    ['spaceCursor', SpaceCursor],
    ['destroyFix', DestroyFix],
    ['visibility', Visibility],
    ['chromeOskFix', ChromeOskFix],
];

export default class GnomeMagicOskExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        const report = checkHooks();
        if (report.pending.length)
            this._watchPendingHooks();
        this._activate(report);
    }

    disable() {
        // session-modes includes unlock-dialog: the on-screen keyboard is needed to type the password on the
        // unlock screen, so the extension stays enabled there too. The handlers that follow what is typed or tapped
        // outside the keyboard (auto-caps.js, chrome-osk-fix.js) are disconnected while the screen is locked.
        // disable() restores everything.
        this._deactivate();
        this._watcher?.destroy();
        this._watcher = null;
        // after _deactivate: features rebuild the layout while turning off, and the watcher sees it
        if (this._recheckId)
            GLib.source_remove(this._recheckId);
        this._recheckId = 0;
        this._rechecked = false;
        this._features = null;
        this._settings = null;
    }

    _activate(report) {
        for (const m of report.missing)
            console.warn(`${LOG} missing hook: ${m}`);
        const off = Object.entries(report.features).filter(([, ok]) => !ok).map(([n]) => n);
        if (off.length)
            console.warn(`${LOG} features disabled because of missing hooks: ${off.join(', ')}`);
        this._features = report.features;    // also read by tools/compat/osk-test.js

        this._active = [];
        for (const [name, Feature] of FEATURE_CLASSES) {
            if (!report.features[name])
                continue;
            const hooks = new Hooks();
            const feature = new Feature(hooks, this._settings, this);
            try {
                feature.enable();
                this._active.push([name, feature, hooks]);
            } catch (e) {
                console.error(`${LOG} ${name} not enabled: ${e}`);
                this._disableFeature(name, feature, hooks);
                this._features[name] = false;
            }
        }
        console.debug(`${LOG} enabled; active features: ${this._active.map(([n]) => n).join(', ')}`);
    }

    /**
     * Without a keyboard the fields, the controller and Key cannot be checked: the check is repeated the
     * first time the keys are built. This wrap is applied before those of the features (it is the innermost
     * one) and removed after them.
     */
    _watchPendingHooks() {
        this._watcher = new Hooks();
        const self = this;
        this._watcher.override(keyboardPrototype(), M.updateLayout, original => function (...args) {
            const result = original.apply(this, args);
            if (!self._recheckId && !self._rechecked) {
                // inside the constructor the keyboard is not Main.keyboard._keyboard yet: wait for an idle
                self._recheckId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                    self._recheckId = 0;
                    self._recheckHooks();
                    return GLib.SOURCE_REMOVE;
                });
            }
            return result;
        });
    }

    _recheckHooks() {
        const report = checkHooks();
        if (report.pending.length)
            return;                      // no keys yet: at the next build
        this._rechecked = true;
        if (this._active.every(([name]) => report.features[name]))
            return;
        // removing the wraps of a single feature would drop the ones stacked on top: start over
        this._deactivate();
        this._activate(report);
    }

    _disableFeature(name, feature, hooks) {
        try {
            feature.disable();
        } catch (e) {
            console.error(`${LOG} ${name}: disable failed: ${e}`);
        }
        hooks.destroy();             // restores any wrap the feature left behind
    }

    _deactivate() {
        // reverse activation order: wraps of the same method come off last to first
        for (const [name, feature, hooks] of (this._active ?? []).reverse())
            this._disableFeature(name, feature, hooks);
        this._active = null;
    }
}
