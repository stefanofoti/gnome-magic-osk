// SPDX-License-Identifier: GPL-3.0-or-later
// Where the single layout is read from: the user's <name>.json file if it exists and is valid, otherwise the one in
// the layouts/ folder of the extension, otherwise the system layout with that name. The outcome is remembered until
// invalidate() drops it; the user's folder is monitored, so a file added, changed or removed applies at once.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {LOG, layoutUri} from '../hooks.js';
import {checkLayout} from './layout-check.js';

const RELOAD_DELAY_MS = 300;     // an editor writes the file in several steps: wait until it is done

export class LayoutSource {
    /** builtInDir: Gio.File of the folder with the layouts of the extension */
    constructor(settings, builtInDir) {
        this._settings = settings;
        this._builtInDir = builtInDir;
        this._checked = new Map();       // name → Gio.File, or null if unusable
        this._monitor = null;
        this._monitorId = 0;
        this._reloadId = 0;
    }

    /** Gio.File of the layout, null if no layout with that name is usable. */
    resolve(name) {
        if (!this._checked.has(name))
            this._checked.set(name, this._find(name));
        return this._checked.get(name);
    }

    /** There is a file for this layout, of the user or built in: no warning if there is none. */
    has(name) {
        return [this._userDir(), this._builtInDir].some(dir => dir?.get_child(`${name}.json`).query_exists(null));
    }

    /** The user's file made the build fail: use the built-in one until the next change. */
    rejectUserFile(name) {
        this._checked.set(name, this._builtIn(name));
    }

    invalidate() {
        this._checked.clear();
    }

    _find(name) {
        if (!/^[\w+.-]+$/.test(name)) {
            console.warn(`${LOG} layout ${name} unusable (invalid name): using the system layouts`);
            return null;
        }
        const file = this._userDir()?.get_child(`${name}.json`);
        if (file?.query_exists(null)) {
            const error = this._check(file);
            if (!error) {
                console.debug(`${LOG} using the user layout ${file.get_path()}`);
                return file;
            }
            console.warn(`${LOG} user layout ${file.get_path()} unusable (${error}): using the built-in one`);
        }
        return this._builtIn(name);
    }

    _builtIn(name) {
        let file = this._builtInDir.get_child(`${name}.json`);
        if (!file.query_exists(null))
            file = Gio.File.new_for_uri(layoutUri(name));
        const error = this._check(file);
        if (error) {
            console.warn(`${LOG} layout ${name} unusable (${error}): using the system layouts`);
            return null;
        }
        return file;
    }

    /** Problem of the layout in the file, or null. */
    _check(file) {
        try {
            // synchronous on purpose: upstream builds the keys synchronously (_updateLayout) and needs the outcome.
            // The file is a few KB, and it is read once: the outcome is remembered (see resolve)
            return checkLayout(new TextDecoder().decode(file.load_contents(null)[1]));
        } catch (e) {
            return e.message;
        }
    }

    /** user-layouts-dir; empty = ~/.local/share/gnome-magic-osk/layouts. */
    _userDir() {
        let path = this._settings.get_string('user-layouts-dir').trim();
        if (!path)
            path = GLib.build_filenamev([GLib.get_user_data_dir(), 'gnome-magic-osk', 'layouts']);
        else if (path === '~' || path.startsWith('~/'))
            path = GLib.get_home_dir() + path.slice(1);
        if (GLib.path_is_absolute(path))
            return Gio.File.new_for_path(path);
        console.warn(`${LOG} user layout folder ignored, not an absolute path: ${path}`);
        return null;
    }

    watch(onChange) {
        this.unwatch();
        const dir = this._userDir();
        if (!dir)
            return;
        try {
            // a folder that does not exist yet is not monitored: create it
            GLib.mkdir_with_parents(dir.get_path(), 0o700);
            this._monitor = dir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
            // an editor saves to a temporary file and renames it: the .json name is then in other_file
            this._monitorId = this._monitor.connect('changed', (_m, file, otherFile) => {
                if (![file, otherFile].some(f => f?.get_basename()?.endsWith('.json')))
                    return;
                this._clearReload();
                this._reloadId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RELOAD_DELAY_MS, () => {
                    this._reloadId = 0;
                    onChange();
                    return GLib.SOURCE_REMOVE;
                });
            });
        } catch (e) {
            console.warn(`${LOG} user layout folder not monitored: ${e.message}`);
        }
    }

    _clearReload() {
        if (this._reloadId) {
            GLib.source_remove(this._reloadId);
            this._reloadId = 0;
        }
    }

    unwatch() {
        this._clearReload();
        if (!this._monitor)
            return;
        this._monitor.disconnect(this._monitorId);
        this._monitor.cancel();
        this._monitor = null;
        this._monitorId = 0;
    }
}
