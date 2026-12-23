// SPDX-License-Identifier: GPL-3.0-or-later
// Geometry: width, height, suggestion bar.
//
// Width: AspectContainer limits the width to height × ratio, and the Clutter.GridLayout of the keys gives the
// leftover pixels to the first columns. In fill mode the ratio passed therefore does not limit anything, and a
// horizontal padding makes the space of the keys an exact multiple of the grid columns, with equal side margins.
// The emoji panel is in the same container and gets the same width.
// Suggestion bar: upstream it is as high as its content, so it grows at the first word and shrinks when the words go
// away, and the keys move. Here it always has the height of a bar with words, measured when the style changes.
// With the suggestion bar hidden the height is rounded in the same way.
// Without the number row (number-row off) the layout has a row less: the height without the suggestion bar is reduced
// in proportion, so the keys keep their size. It is computed again when the number of rows changes, after the layout
// has been rebuilt.
// The mode depends on the orientation of the keyboard's monitor; in stretch mode the ratio of the layout is
// multiplied by stretch-factor. With the single layout off, the upstream layouts for numbers, phone and digits (few
// keys) keep their natural width if stretch-exclude-special.
// Shift highlight: in the uppercase levels the Shift keys have the latched style; upstream only uses it for the
// locked level, and in that case the icon changes too.
// Rotation and monitor changes: upstream connects monitors-changed to this._relayout.bind(this) in the Keyboard
// constructor, so a keyboard created before activation calls the original, and one created while active calls the
// wrap even after deactivation. monitors-changed is therefore connected here too (after upstream), and the wrap
// does nothing if the feature is not active.
// Performance: _setActiveLevel may be called several times per key (auto-capitalization, cursor moved), nearly always
// with the level already active, when upstream touches nothing: the wrap only works if the page has changed. setRatio
// always queues a relayout of the keyboard: it is only called if the ratio changes. Settings are read once and again
// when they change; several changes together (Restore in the preferences) give a single update.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {KEY_SIZE, M, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';

const FULL_ROWS = 5;                 // rows of the layouts with the number row: the height settings refer to them
const SUGGESTION_PROBE = 'Åg😀';
const SHIFTED_LEVELS = ['shift', 'opt+shift'];
const KEYS = ['width-mode-landscape', 'width-mode-portrait', 'stretch-factor', 'stretch-exclude-special',
    'fixed-layout', 'number-row', 'height-landscape', 'height-portrait', 'show-suggestions'];
// purposes for which upstream loads a dedicated narrow layout (keyboard.js, _updateLayout)
const SPECIAL_PURPOSES = [
    Clutter.InputContentPurpose.DIGITS,
    Clutter.InputContentPurpose.NUMBER,
    Clutter.InputContentPurpose.PHONE,
];

export class Geometry extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'geometry');
        this._active = false;
        this._cfg = null;                // values of the settings (KEYS)
        this._refreshId = 0;
        this._bar = null;                // {suggestions, node}: style the height of the bar was measured with
        this._rows = new WeakMap();      // keyboard → rows of the page its height was computed for
    }

    enable() {
        this._active = true;
        this._loadSettings();
        const proto = keyboardPrototype();
        const self = this;
        const after = (name, fn) => {
            this.wrap(proto, name, original => function (...args) {
                const result = original.apply(this, args);
                if (self._active && priv.alive(this))     // not keyboards already destroyed
                    self.safe(() => fn(this));
                return result;
            });
        };
        // _relayout: height, then width (monitor or orientation changed)
        after(M.relayout, kb => {
            this._applySuggestionsHeight(kb);
            this._applyHeight(kb);
            this._applySuggestions(kb);
            this._applyWidth(kb);
        });
        // _setActiveLevel: upstream only sets the ratio again if the page changes; with the same page it does
        // nothing, and neither does the wrap
        this.wrap(proto, M.setActiveLevel, original => function (...args) {
            const before = priv.currentPage(this);
            const result = original.apply(this, args);
            if (self._active && priv.currentPage(this) !== before && priv.alive(this)) {
                self.safe(() => {
                    if (self._rows.has(this) && self._rows.get(this) !== priv.pageRatio(this)?.[1])
                        self._applyHeight(this);
                    self._applyWidth(this);
                    self._applyShiftHighlight(this, true);
                });
            }
            return result;
        });
        // _setLatched: a tap on Shift calls _setActiveLevel('shift') and then _setLatched(false), which removes
        // the highlight from the Shift keys: put it back
        after(M.setLatched, kb => this._applyShiftHighlight(kb, true));
        // addSuggestion: upstream shows the bar again at every suggested word
        after(M.addSuggestion, kb => this._applySuggestions(kb));

        for (const key of KEYS)
            this._settings.connectObject(`changed::${key}`, () => this._scheduleRefresh(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this._refresh(), this);
        this._refresh();
    }

    disable() {
        this._active = false;
        this._bar = null;
        this._settings.disconnectObject(this);
        if (this._refreshId) {
            GLib.source_remove(this._refreshId);
            this._refreshId = 0;
        }
        Main.layoutManager.disconnectObject(this);
        this.unwrap();

        const kb = currentKeyboard();
        if (!kb)
            return;
        this.safe(() => {
            this._applyShiftHighlight(kb, false);
            const aspect = priv.aspectContainer(kb);
            aspect?.set_style(null);
            const ratio = priv.pageRatio(kb);
            if (aspect && ratio)
                aspect.setRatio(...ratio);
            const suggestions = priv.suggestions(kb);
            suggestions?.show();
            suggestions?.disconnectObject(this);
            if (suggestions)
                suggestions.height = -1;
            kb.height = -1;              // otherwise the original takes our height as the minimum
            priv.relayout(kb);           // the original again: upstream height
        });
    }

    _loadSettings() {
        const s = this._settings;
        this._cfg = {
            modeLandscape: s.get_string('width-mode-landscape'),
            modePortrait: s.get_string('width-mode-portrait'),
            stretchFactor: Math.clamp(s.get_double('stretch-factor'), 1.0, 3.0),
            excludeSpecial: s.get_boolean('stretch-exclude-special'),
            fixedLayout: s.get_boolean('fixed-layout'),
            numberRow: s.get_boolean('number-row'),
            heightLandscape: s.get_double('height-landscape'),
            heightPortrait: s.get_double('height-portrait'),
            showSuggestions: s.get_boolean('show-suggestions'),
        };
    }

    /** Settings changed: a single update for all the changes of the same cycle. */
    _scheduleRefresh() {
        if (this._refreshId)
            return;
        this._refreshId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._refreshId = 0;
            this.safe(() => this._loadSettings());
            this._refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Applies everything again to the existing keyboard, without rebuilding it. */
    _refresh() {
        const kb = currentKeyboard();
        if (kb)
            this.safe(() => {
                priv.relayout(kb);               // goes through the wrap: height, bar, width
                this._applyShiftHighlight(kb, true);
            });
    }

    _landscape() {
        const monitor = Main.layoutManager.keyboardMonitor;
        return monitor ? monitor.width > monitor.height : true;
    }

    /** Width mode for the current orientation and the purpose of the field. */
    _widthMode(kb) {
        const cfg = this._cfg;
        const mode = this._landscape() ? cfg.modeLandscape : cfg.modePortrait;
        if (mode !== 'natural' && !cfg.fixedLayout && cfg.excludeSpecial &&
            SPECIAL_PURPOSES.includes(priv.purpose(kb)))
            return 'natural';
        return mode;
    }

    _applyHeight(kb) {
        const monitor = Main.layoutManager.keyboardMonitor;
        if (!monitor)
            return;
        // with an explicit height get_preferred_height returns that one: measure the content without it
        kb.height = -1;
        const [minHeight] = kb.get_preferred_height(-1);
        const cfg = this._cfg;
        const rows = priv.pageRatio(kb)?.[1] ?? FULL_ROWS;
        this._rows.set(kb, rows);
        const scale = cfg.fixedLayout && !cfg.numberRow && rows < FULL_ROWS ? rows / FULL_ROWS : 1;
        const full = monitor.height * (this._landscape() ? cfg.heightLandscape : cfg.heightPortrait);
        const bar = cfg.showSuggestions ? priv.suggestions(kb)?.height ?? 0 : 0;
        const target = bar + (full - bar) * scale;       // the bar has the same height whatever the rows
        kb.height = Math.round(Math.clamp(target, minHeight, monitor.height / 2));
    }

    _applyShiftHighlight(kb, enabled) {
        if (priv.latched(kb))
            return;                       // level locked: upstream handles style and icon
        const on = enabled && SHIFTED_LEVELS.includes(priv.levelName(kb));
        for (const key of priv.shiftKeys(priv.currentPage(kb)))
            key.setLatched(on);
    }

    _applySuggestions(kb) {
        const suggestions = priv.suggestions(kb);
        if (suggestions)
            suggestions.visible = this._cfg.showSuggestions;
    }

    /** Fixed height of the suggestion bar: the one it has with a word, or with an emoji if higher. */
    _applySuggestionsHeight(kb) {
        const suggestions = priv.suggestions(kb);
        if (!suggestions || !this._cfg.showSuggestions)
            return;
        const node = suggestions.get_theme_node();      // the same object until theme, font or scale change
        if (this._bar?.suggestions === suggestions && this._bar.node === node)
            return;
        const probe = new St.Button({label: SUGGESTION_PROBE});
        suggestions.add_child(probe);
        suggestions.height = -1;
        const [, height] = suggestions.get_preferred_height(-1);
        probe.destroy();
        suggestions.height = Math.ceil(height);
        if (this._bar?.suggestions !== suggestions)
            suggestions.connectObject('style-changed', () => this._onSuggestionsStyle(suggestions), this);
        this._bar = {suggestions, node};
    }

    /** Theme or text size changed with the keyboard open: a new measure, outside the style update in progress. */
    _onSuggestionsStyle(suggestions) {
        this.safe(() => {
            if (this._cfg.showSuggestions && this._bar?.node !== suggestions.get_theme_node())
                this._scheduleRefresh();
        });
    }

    _applyWidth(kb) {
        const aspect = priv.aspectContainer(kb);
        const ratio = priv.pageRatio(kb);
        const monitor = Main.layoutManager.keyboardMonitor;
        if (!aspect || !ratio || !monitor)
            return;
        const [nCols, nRows] = ratio;
        const mode = this._widthMode(kb);

        if (mode === 'natural') {
            aspect.set_style(null);
            this._setRatio(aspect, nCols, nRows);
            return;
        }
        if (mode === 'stretch') {
            aspect.set_style(null);
            this._setRatio(aspect, nCols * this._cfg.stretchFactor, nRows);
            return;
        }

        // fill: available width rounded to a multiple of the grid columns
        const node = kb.get_theme_node();
        const hFrame = node.get_horizontal_padding() +
            node.get_border_width(St.Side.LEFT) + node.get_border_width(St.Side.RIGHT);
        const available = Math.floor(monitor.width - hFrame);
        const columns = Math.round(nCols * KEY_SIZE);
        const width = Math.floor(available / columns) * columns;
        const dx = available - width;
        let style = `padding-left: ${Math.floor(dx / 2)}px; padding-right: ${Math.ceil(dx / 2)}px;`;

        // height: rounded to the grid rows only if the suggestion bar is hidden, because only then is the
        // height of the container known before allocation
        if (!priv.suggestions(kb)?.visible && kb.height > 0) {
            const vFrame = node.get_vertical_padding() +
                node.get_border_width(St.Side.TOP) + node.get_border_width(St.Side.BOTTOM);
            const height = Math.floor(kb.height - vFrame);
            const rows = Math.round(nRows * KEY_SIZE);
            const dy = height - Math.floor(height / rows) * rows;
            style += ` padding-top: ${Math.floor(dy / 2)}px; padding-bottom: ${Math.ceil(dy / 2)}px;`;
        }
        aspect.set_style(style);          // St does nothing if the style is the same
        this._setRatio(aspect, available, 1);     // no limit: the padding decides
    }

    /** setRatio only if the ratio changes: upstream always queues a relayout of the keyboard. */
    _setRatio(aspect, relWidth, relHeight) {
        if (priv.aspectRatio(aspect) !== relWidth / relHeight)
            aspect.setRatio(relWidth, relHeight);
    }
}
