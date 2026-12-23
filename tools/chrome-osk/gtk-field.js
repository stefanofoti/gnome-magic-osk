#!/usr/bin/env -S gjs -m
// GTK4 app for comparison: a button and a text field; the window title reports the state of the field.
import Gtk from 'gi://Gtk?version=4.0';
import GLib from 'gi://GLib';

Gtk.init();
const loop = new GLib.MainLoop(null, false);
const window = new Gtk.Window({default_width: 900, default_height: 600});
const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 40,
    margin_top: 40, margin_start: 40, margin_end: 40});
const entry = new Gtk.Entry({height_request: 60});
const button = new Gtk.Button({label: 'button', height_request: 60});
box.append(button);
box.append(entry);
window.set_child(box);
const report = () => {
    window.title = `GTK|${entry.text}|`;
};
entry.connect('changed', report);
window.connect('close-request', () => loop.quit());
report();
button.grab_focus();
window.present();
loop.run();
