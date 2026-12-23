#!/usr/bin/env -S gjs -m
// Test app (GTK4): logs to stdout every key event received (keyval, modifiers) and the content and cursor of
// the text field. Usage: gjs -m tools/devkit/keylog.js > log
// OSK_PURPOSE=url|email|number|digits|phone|pin|terminal|… sets the purpose of the field (Gtk.InputPurpose);
// OSK_HINTS=uppercase-sentences,lowercase,… its hints (Gtk.InputHints).
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';

const app = new Gtk.Application({application_id: 'local.osk.KeyLog'});
const log = (...a) => print(`${GLib.get_monotonic_time() / 1000 | 0} ${a.join(' ')}`);
const mods = s => ['SHIFT', 'CONTROL', 'ALT', 'SUPER', 'META', 'HYPER']
    .filter(m => s & Gdk.ModifierType[`${m}_MASK`]).join('+') || '-';

app.connect('activate', () => {
    const win = new Gtk.ApplicationWindow({application: app, title: 'osk keylog', default_width: 900, default_height: 300});
    const view = new Gtk.TextView({monospace: true});
    view.buffer.text = 'one two three four';
    const purpose = GLib.getenv('OSK_PURPOSE');
    if (purpose) {
        view.input_purpose = Gtk.InputPurpose[purpose.toUpperCase()];
        log('PURPOSE', purpose, view.input_purpose);
    }
    // OSK_HINTS=uppercase-sentences,lowercase,… sets the hints of the field (Gtk.InputHints)
    const hints = GLib.getenv('OSK_HINTS');
    if (hints) {
        view.input_hints = hints.split(',').reduce((h, n) => h | Gtk.InputHints[n.trim().toUpperCase().replace(/-/g, '_')], 0);
        log('HINTS', hints, view.input_hints);
    }
    const ctl = new Gtk.EventControllerKey();
    ctl.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
    ctl.connect('key-pressed', (_c, keyval, _code, state) => { log('PRESS', Gdk.keyval_name(keyval), mods(state)); return false; });
    ctl.connect('key-released', (_c, keyval, _code, state) => log('RELEASE', Gdk.keyval_name(keyval), mods(state)));
    view.add_controller(ctl);
    const dump = () => {
        const b = view.buffer, it = b.get_iter_at_mark(b.get_insert());
        const [sel, s, e] = b.get_selection_bounds();
        log('TEXT', JSON.stringify(b.text), 'cursor', it.get_offset(), sel ? `sel ${s.get_offset()}-${e.get_offset()}` : '');
    };
    view.buffer.connect('changed', dump);
    view.buffer.connect('mark-set', (_b, _i, m) => { if (m.get_name() === 'insert') dump(); });
    win.connect('notify::is-active', () => log('ACTIVE', win.is_active));
    win.set_child(view);
    win.present();
    view.grab_focus();
    view.buffer.place_cursor(view.buffer.get_end_iter());
});
app.run([]);
