// SPDX-License-Identifier: GPL-3.0-or-later
// Preferences: the schema keys, which apply without a restart, and restoring the defaults.

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GioUnix from 'gi://GioUnix';
import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

// labels are translated when the window is created: at module level gettext is not ready yet
const widthModes = () => [
    ['natural', _('Natural (as in GNOME)')],
    ['stretch', _('Stretched')],
    ['fill', _('Full width')],
];

const showModes = () => [
    ['auto', _('Automatic')],
    ['always', _('Always')],
    ['never', _('Manual only')],
];

const layouts = () => [
    ['auto', _('Automatic choice')],
    ['gnome-magic-osk-it', _('Italian')],
    ['gnome-magic-osk-us', _('English (US)')],
    ['gnome-magic-osk-de', _('German')],
    ['gnome-magic-osk-es', _('Spanish')],
    ['gnome-magic-osk-pt', _('Portuguese')],
    ['gnome-magic-osk-fr', _('French (QWERTY)')],
];

export default class GnomeMagicOskPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        // keys are watched while the window is open, then the handlers are disconnected
        const handlers = [];
        const watch = (key, fn) => handlers.push(settings.connect(`changed::${key}`, fn));
        window.connect('close-request', () => {
            handlers.splice(0).forEach(id => settings.disconnect(id));
            return false;
        });

        const page = new Adw.PreferencesPage({title: _('Keyboard'), icon_name: 'input-keyboard-symbolic'});

        const layout = new Adw.PreferencesGroup({title: _('Layout')});
        layout.add(this._switch(settings, 'fixed-layout', _('Single layout'),
            _('The same layout in every field and with every language')));
        // a name set by hand (personal layout) stays among the choices
        const name = settings.get_string('fixed-layout-name');
        const names = layouts();
        if (!names.some(([nick]) => nick === name))
            names.push([name, name]);
        const nameRow = this._enumRow(settings, watch, 'fixed-layout-name', _('Keyboard layout'),
            _('Automatic choice: the language of your first input source, otherwise English (US)'), names);
        settings.bind('fixed-layout', nameRow, 'sensitive', Gio.SettingsBindFlags.GET);
        layout.add(nameRow);
        const rowSwitch = this._switch(settings, 'number-row', _('Number row'),
            _('When off, digits are in ?123 and in the long press of the top letters, and the keyboard is lower'));
        settings.bind('fixed-layout', rowSwitch, 'sensitive', Gio.SettingsBindFlags.GET);
        layout.add(rowSwitch);
        const numericSwitch = this._switch(settings, 'numeric-symbols', _('Open ?123 in numeric fields'),
            _('Number, phone, digit and PIN fields'));
        settings.bind('fixed-layout', numericSwitch, 'sensitive', Gio.SettingsBindFlags.GET);
        layout.add(numericSwitch);
        layout.add(this._folder(settings, watch));
        page.add(layout);

        const geometry = new Adw.PreferencesGroup({title: _('Size')});
        geometry.add(this._enumRow(settings, watch, 'width-mode-landscape', _('Width in landscape'), null, widthModes()));
        geometry.add(this._enumRow(settings, watch, 'width-mode-portrait', _('Width in portrait'), null, widthModes()));
        geometry.add(this._spin(settings, 'stretch-factor', _('Stretch factor'),
            _('For the “Stretched” width: multiple of the natural width'), 1.0, 3.0, 0.1, 1));
        geometry.add(this._switch(settings, 'stretch-exclude-special', _('Numeric layouts at natural width'),
            _('Without the single layout: number, phone and digit layouts are not widened')));
        geometry.add(this._spin(settings, 'height-landscape', _('Height in landscape'),
            _('Fraction of the screen height'), 0.20, 0.50, 0.01, 2));
        geometry.add(this._spin(settings, 'height-portrait', _('Height in portrait'),
            _('Fraction of the rotated screen height'), 0.15, 0.50, 0.01, 2));
        geometry.add(this._switch(settings, 'show-suggestions', _('Suggestion bar'),
            _('Completes words with ibus-typing-booster, if installed; takes height above the keys')));
        page.add(geometry);

        const look = new Adw.PreferencesGroup({title: _('Appearance')});
        look.add(this._spin(settings, 'key-gap', _('Space between keys'), _('Pixels'), 0, 8, 1, 0));
        look.add(this._spin(settings, 'key-radius', _('Key corners'), _('Radius in pixels, 0 = sharp corners'), 0, 24, 1, 0));
        look.add(this._spin(settings, 'font-scale', _('Font size'), _('Text and icons on the keys'), 0.8, 1.5, 0.05, 2));
        look.add(this._switch(settings, 'show-hints', _('Hints on keys'),
            _('Accented vowel and Shift character, in small')));
        look.add(this._switch(settings, 'numeric-hint', _('Highlight digits in numeric fields'),
            _('Number, phone, digit and PIN fields: digit keys use the accent colour')));
        page.add(look);

        const keys = new Adw.PreferencesGroup({title: _('Special keys')});
        keys.add(this._switch(settings, 'super-tap-overview', _('Tap on Super opens the overview'),
            _('With a long press Super applies to the next key')));
        keys.add(this._switch(settings, 'modifier-lock-on-double-tap', _('Lock with a double tap'),
            _('Ctrl and Alt stay active until tapped again')));
        keys.add(this._switch(settings, 'key-repeat', _('Repeat held keys'),
            _('Arrows, Delete and space')));
        keys.add(this._switch(settings, 'space-cursor', _('Move the cursor with the space bar'),
            _('Slide left or right on it; with Shift the text is selected')));
        keys.add(this._switch(settings, 'symbols-return', _('Back to the letters after a symbol'),
            _('In ?123, with a space after a symbol; not after digits')));
        page.add(keys);

        const appearance = new Adw.PreferencesGroup({title: _('Opening')});
        appearance.add(this._enumRow(settings, watch, 'show-mode', _('Keyboard opening'),
            _('Automatic: with a touchscreen. Manual only: swipe from the bottom edge or panel button'), showModes()));
        appearance.add(this._switch(settings, 'panel-button', _('Panel button'),
            _('Opens and closes the keyboard, even with a physical keyboard attached')));
        appearance.add(this._switch(settings, 'chrome-osk-fix', _('Fix the on-screen keyboard in Chrome'),
            _('Opens the keyboard when you tap a text field')));
        page.add(appearance);

        page.add(this._blockedApps(settings, watch, window));

        const reset = new Adw.PreferencesGroup();
        const resetRow = new Adw.ActionRow({title: _('Restore defaults'),
            subtitle: _('All settings go back to their default values')});
        const resetButton = new Gtk.Button({label: _('Restore'), valign: Gtk.Align.CENTER,
            css_classes: ['destructive-action']});
        resetButton.connect('clicked', () => this._confirmReset(settings, window));
        resetRow.add_suffix(resetButton);
        reset.add(resetRow);
        page.add(reset);

        window.add(page);
    }

    _confirmReset(settings, window) {
        const dialog = new Adw.AlertDialog({
            heading: _('Restore defaults?'),
            body: _('The excluded apps and the layout folder are cleared too.'),
        });
        dialog.add_response('cancel', _('Cancel'));
        dialog.add_response('reset', _('Restore'));
        dialog.set_response_appearance('reset', Adw.ResponseAppearance.DESTRUCTIVE);
        dialog.connect('response', (_dialog, response) => {
            if (response === 'reset') {
                for (const key of settings.settings_schema.list_keys())
                    settings.reset(key);
            }
        });
        dialog.present(window);
    }

    _switch(settings, key, title, subtitle) {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _spin(settings, key, title, subtitle, min, max, step, digits) {
        const row = new Adw.SpinRow({
            title, subtitle, digits,
            adjustment: new Gtk.Adjustment({lower: min, upper: max, step_increment: step, page_increment: step * 5}),
        });
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    /** Folder of the personal layouts: saved with the apply button, not at every keystroke. */
    _folder(settings, watch) {
        const key = 'user-layouts-dir';
        const row = new Adw.EntryRow({
            title: _('Folder of personal layouts (empty: default)'),
            show_apply_button: true,
            text: settings.get_string(key),
        });
        row.connect('apply', () => settings.set_string(key, row.text.trim()));
        watch(key, () => {
            if (row.text !== settings.get_string(key))
                row.text = settings.get_string(key);
        });
        return row;
    }

    /** Fixed-choice row for an enum string key; choices = [[nick, label], ...]. */
    _enumRow(settings, watch, key, title, subtitle, choices) {
        const row = new Adw.ComboRow({
            title,
            model: Gtk.StringList.new(choices.map(([, label]) => label)),
        });
        if (subtitle)
            row.subtitle = subtitle;
        const sync = () => {
            const i = choices.findIndex(([nick]) => nick === settings.get_string(key));
            if (i >= 0 && row.selected !== i)
                row.selected = i;
        };
        sync();
        watch(key, sync);
        row.connect('notify::selected', () => {
            const nick = choices[row.selected]?.[0];
            if (nick && settings.get_string(key) !== nick)
                settings.set_string(key, nick);
        });
        return row;
    }

    /** Excluded apps: list of app ids with buttons to add and remove them. */
    _blockedApps(settings, watch, window) {
        const key = 'blocked-apps';
        const group = new Adw.PreferencesGroup({
            title: _('Excluded apps'),
            description: _('The keyboard does not open by itself in these apps; it can still be opened manually'),
        });
        const addButton = new Gtk.Button({label: _('Add app'), valign: Gtk.Align.CENTER});
        addButton.connect('clicked', () => this._addAppDialog(settings, key, window));
        group.set_header_suffix(addButton);

        let rows = [];
        const rebuild = () => {
            for (const row of rows)
                group.remove(row);
            rows = [];
            const ids = settings.get_strv(key);
            if (ids.length === 0) {
                const empty = new Adw.ActionRow({title: _('No excluded apps'), activatable: false, selectable: false});
                rows.push(empty);
                group.add(empty);
                return;
            }
            for (const id of ids) {
                const app = GioUnix.DesktopAppInfo.new(id);
                const row = new Adw.ActionRow({title: GLib.markup_escape_text(app ? app.get_display_name() : id, -1),
                    subtitle: GLib.markup_escape_text(id, -1)});
                const icon = app?.get_icon()
                    ? new Gtk.Image({gicon: app.get_icon(), pixel_size: 32})
                    : new Gtk.Image({icon_name: 'application-x-executable-symbolic', pixel_size: 32});
                row.add_prefix(icon);
                const remove = new Gtk.Button({icon_name: 'user-trash-symbolic', valign: Gtk.Align.CENTER,
                    css_classes: ['flat'], tooltip_text: _('Remove')});
                remove.connect('clicked', () => settings.set_strv(key, settings.get_strv(key).filter(x => x !== id)));
                row.add_suffix(remove);
                rows.push(row);
                group.add(row);
            }
        };
        rebuild();
        watch(key, rebuild);
        return group;
    }

    /** Dialog with the installed apps not excluded yet, filtered by name or id. */
    _addAppDialog(settings, key, window) {
        const current = settings.get_strv(key);
        const apps = Gio.AppInfo.get_all()
            .filter(a => a.should_show() && a.get_id() && !current.includes(a.get_id()))
            .sort((a, b) => a.get_display_name().localeCompare(b.get_display_name()));

        const dialog = new Adw.Dialog({title: _('Add app'), content_width: 420, content_height: 560});
        const search = new Gtk.SearchEntry({margin_top: 12, margin_start: 12, margin_end: 12,
            placeholder_text: _('Search')});
        const list = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'],
            margin_top: 12, margin_bottom: 12, margin_start: 12, margin_end: 12});
        const haystacks = new Map();
        for (const app of apps) {
            const id = app.get_id();
            const row = new Adw.ActionRow({title: GLib.markup_escape_text(app.get_display_name(), -1), activatable: true});
            row.add_prefix(new Gtk.Image({gicon: app.get_icon() ?? Gio.ThemedIcon.new('application-x-executable-symbolic'),
                pixel_size: 32}));
            row.connect('activated', () => {
                const ids = settings.get_strv(key);
                if (!ids.includes(id))
                    settings.set_strv(key, [...ids, id]);
                dialog.close();
            });
            haystacks.set(row, `${app.get_display_name()} ${id}`.toLowerCase());
            list.append(row);
        }
        list.set_filter_func(row => {
            const q = search.text.trim().toLowerCase();
            return !q || haystacks.get(row)?.includes(q);
        });
        search.connect('search-changed', () => list.invalidate_filter());

        const scroll = new Gtk.ScrolledWindow({vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER, child: list});
        const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL});
        box.append(search);
        box.append(scroll);
        const toolbar = new Adw.ToolbarView({content: box});
        toolbar.add_top_bar(new Adw.HeaderBar());
        dialog.set_child(toolbar);
        dialog.present(window);
    }
}
