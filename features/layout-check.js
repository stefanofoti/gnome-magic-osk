// SPDX-License-Identifier: GPL-3.0-or-later
// Check of a layout before handing it to KeyboardModel: a key of the wrong type makes upstream _addRowKeys throw,
// and the keyboard is no longer created. Same rules as tools/validate-layout.py, limited to what can break the
// keyboard. No imports other than keyvals.js: the module can be tested in Node too.

import {isModifierKeyval, toKeyval} from './keyvals.js';

const ACTIONS = new Set(['hide', 'languageMenu', 'emoji', 'modifier', 'delete', 'levelSwitch']);
const KEYVAL_RE = /^(0x)?[0-9a-f]+$/i;

const isObject = v => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = v => typeof v === 'string' && v.length > 0;

function checkKey(key, levelNames) {
    const {strings, keyval, action, label, iconName} = key;
    if (strings !== undefined && !(Array.isArray(strings) && strings.every(isText)))
        return 'strings must be a list of non-empty strings';
    if (keyval !== undefined && !(typeof keyval === 'string' && KEYVAL_RE.test(keyval)))
        return `invalid keyval: ${keyval}`;
    if (action !== undefined && !ACTIONS.has(action))
        return `unknown action: ${action}`;
    if (action === undefined && keyval === undefined && !strings?.length)
        return 'key with no action, keyval or strings';
    if (action === 'levelSwitch' && !levelNames.has(key.level))
        return `levelSwitch to missing level ${key.level}`;
    if (action === 'modifier' && !(keyval !== undefined && isModifierKeyval(toKeyval(keyval))))
        return 'modifier without a modifier keyval';
    for (const [name, value] of [['label', label], ['iconName', iconName]]) {
        if (value !== undefined && typeof value !== 'string')
            return `${name} is not a string`;
    }
    for (const name of ['width', 'height', 'leftOffset']) {
        const v = key[name];
        if (v !== undefined && !(Number.isFinite(v) && v >= 0))
            return `invalid ${name}: ${v}`;
    }
    return null;
}

/** @returns {string|null} the first error, or null if the layout can be loaded */
export function checkLayout(text) {
    let levels;
    try {
        levels = JSON.parse(text)?.levels;
    } catch (e) {
        return e.message;
    }
    if (!Array.isArray(levels) || levels.length === 0)
        return 'no levels';
    const names = new Set(levels.map(l => l?.level));
    if (!names.has('default'))
        return 'missing level default';
    for (const level of levels) {
        if (!isText(level?.level) || !Array.isArray(level.rows) || level.rows.length === 0)
            return `level ${level?.level} has no rows`;
        for (const row of level.rows) {
            if (!Array.isArray(row) || !row.every(isObject))
                return `invalid row in level ${level.level}`;
            for (const key of row) {
                const error = checkKey(key, names);
                if (error)
                    return `level ${level.level}: ${error}`;
            }
            if (!row.some(key => (key.width ?? 1) > 0))
                return `empty row in level ${level.level}`;
        }
    }
    return null;
}
