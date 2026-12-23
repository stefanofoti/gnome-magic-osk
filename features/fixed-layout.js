// SPDX-License-Identifier: GPL-3.0-or-later
// Single layout: the same one with every language and in every field.
//
// The wrap of _updateLayout replaces group and purpose with (name of the layout, NORMAL) and has KeyboardModel read the
// file chosen by layout-source.js (withLayoutFile in hooks.js). If the layout cannot be loaded, the original gets the
// real group and purpose.
//
// fixed-layout-name = auto: the Italian layout if the first input source is Italian, otherwise the US one. The first
// source and not the active one: the layout must not change when the language is switched.
//
// number-row off: the layout named <name>-compact is used if there is one; a personal layout without a compact variant
// stays as it is.
//
// Useless rebuilds: upstream recreates all the keys whenever the purpose or the group changes, but here the result
// would be identical. If the keyboard already has the single
// layout, the wrap of _updateKeys only does what would be visible: it turns the modifiers off and goes back to the
// default level. Rebuilds requested by the extension always go through.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import {getInputSourceManager} from 'resource:///org/gnome/shell/ui/status/keyboard.js';
import {LOG, M, currentKeyboard, keyboardPrototype, priv, withLayoutFile} from '../hooks.js';
import {Feature} from './feature.js';
import {automaticLayout, compactLayout} from './layout-choice.js';
import {LayoutSource} from './layout-source.js';

const KEYS = ['fixed-layout', 'fixed-layout-name', 'number-row', 'user-layouts-dir'];

export class FixedLayout extends Feature {
    constructor(hooks, settings, extension) {
        super(hooks, settings, 'fixed layout');
        this._source = new LayoutSource(settings, extension.dir.get_child('layouts'));
        this._sources = null;            // input sources, for the automatic choice
        this._built = new WeakSet();     // keyboards built with the single layout
        this._force = false;             // rebuild requested by the extension
        this._name = undefined;          // result of _fixedName (undefined: to be computed)
        this._reloadIdleId = 0;
    }

    enable() {
        this._sources = getInputSourceManager();
        const proto = keyboardPrototype();
        const self = this;

        this.wrap(proto, M.updateLayout, original => function (groupName, purpose) {
            self.safe(() => priv.forgetModifierKeys(this));
            const name = self.safe(() => self._fixedName(), null);
            if (!name)
                return original.call(this, groupName, purpose);
            const build = () => withLayoutFile(name, self._source.resolve(name),
                () => original.call(this, name, Clutter.InputContentPurpose.NORMAL));
            try {
                return build();
            } catch (e) {
                // the check is not enough: without this fallback there would be no keyboard at all
                console.warn(`${LOG} user layout ${name} failed to load (${e.message}): using the built-in one`);
                self._source.rejectUserFile(name);
                self._name = undefined;
                return self.safe(() => self._fixedName(), null) ? build() : original.call(this, groupName, purpose);
            }
        });

        this.wrap(proto, M.updateKeys, original => function (...args) {
            if (!self._force && self._built.has(this) && priv.hasLevel(this, 'default') &&
                self.safe(() => self._fixedName(), null)) {
                priv.disableAllModifiers(this);
                priv.setActiveLevel(this, 'default');
                return undefined;
            }
            const result = original.apply(this, args);
            if (self.safe(() => self._fixedName(), null))
                self._built.add(this);
            else
                self._built.delete(this);
            return result;
        });

        // GNOME 50 has no _shouldShowEmoji: emoji depends on the purpose, which here is always NORMAL. In 51 it is
        // false without an active field and the emoji key would disappear.
        if (typeof proto[M.shouldShowEmoji] === 'function') {
            this.wrap(proto, M.shouldShowEmoji, original => function (...args) {
                return self.safe(() => self._fixedName(), null) ? true : original.apply(this, args);
            });
        }

        for (const key of KEYS)
            this._settings.connectObject(`changed::${key}`, () => this._scheduleReload(), this);
        this._settings.connectObject('changed::user-layouts-dir', () => this._watch(), this);
        this._sources.connectObject('sources-changed', () => this._onSourcesChanged(), this);
        this._watch();
        this._rebuild();
    }

    disable() {
        this._settings.disconnectObject(this);
        this._sources.disconnectObject(this);
        this._sources = null;
        this._source.unwatch();
        if (this._reloadIdleId) {
            GLib.source_remove(this._reloadIdleId);
            this._reloadIdleId = 0;
        }
        this.unwrap();
        this.safe(() => priv.forgetModifierKeys(currentKeyboard()));
        this._rebuild();                 // original: layout of the active language and of the purpose
        this._invalidate();
    }

    /** The first input source may have changed the automatic choice. */
    _onSourcesChanged() {
        const before = this._name;
        this._name = undefined;
        if (before !== undefined && this._fixedName() !== before)
            this._scheduleReload();
    }

    /** Name of the single layout to use, or null for the upstream behaviour. */
    _fixedName() {
        if (this._name === undefined) {
            const name = this._settings.get_boolean('fixed-layout') ? this._chosenName() : null;
            const compact = name !== null && !this._settings.get_boolean('number-row') ? compactLayout(name) : null;
            if (compact && this._source.has(compact) && this._source.resolve(compact))
                this._name = compact;
            else
                this._name = name !== null && this._source.resolve(name) ? name : null;
        }
        return this._name;
    }

    _chosenName() {
        const name = this._settings.get_string('fixed-layout-name');
        return name === 'auto' ? automaticLayout(this._sources.inputSources[0]?.xkbId) : name;
    }

    _invalidate() {
        this._source.invalidate();
        this._name = undefined;
    }

    _watch() {
        this._source.watch(() => {
            this._invalidate();
            this._rebuild();
        });
    }

    /** Settings changed: the name applies at once, the rebuild only once for all the changes. */
    _scheduleReload() {
        this._invalidate();
        if (this._reloadIdleId)
            return;
        this._reloadIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._reloadIdleId = 0;
            this._invalidate();
            this._rebuild();
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Rebuilds the keys of the existing keyboard, so that the change is visible at once. */
    _rebuild() {
        const kb = currentKeyboard();
        if (!kb)
            return;
        this._force = true;
        this.safe(() => priv.updateKeys(kb));
        this._force = false;
    }
}
