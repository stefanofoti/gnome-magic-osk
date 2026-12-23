import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {checkLayout} from '../features/layout-check.js';

const root = new URL('..', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const LANGUAGES = ['it', 'us', 'de', 'es', 'pt', 'fr'];
const VARIANTS = [...LANGUAGES, ...LANGUAGES.map(id => `${id}-compact`)];
const one = key => JSON.stringify({levels: [{level: 'default', rows: [[key]]}]});

test('the built-in layouts pass', () => {
    for (const id of VARIANTS)
        assert.equal(checkLayout(read(`layouts/gnome-magic-osk-${id}.json`)), null, id);
});

test('the kinds of keys used by the GNOME layouts pass', () => {
    for (const key of [
        {strings: ['e', 'è', 'é']}, {iconName: 'osk-enter-symbolic', keyval: '0xff0d', width: 1.5},
        {action: 'languageMenu', iconName: 'osk-layout-symbolic'}, {action: 'emoji'}, {action: 'hide'},
        {action: 'delete', width: 1.5}, {action: 'levelSwitch', level: 'default'}, {strings: ['a'], leftOffset: 0.5},
        {action: 'modifier', label: 'Ctrl', keyval: '0xffe3'},
    ])
        assert.equal(checkLayout(one(key)), null, JSON.stringify(key));
});

test('the built-in layouts have the same geometry and the same special keys', () => {
    const shape = id => JSON.parse(read(`layouts/gnome-magic-osk-${id}.json`)).levels.map(l => [l.level, l.mode,
        l.rows.map(row => row.map(k => [k.width, k.action, k.keyval, k.level, k.iconName, !!k.strings]))]);
    for (const id of LANGUAGES) {
        assert.deepEqual(shape(id), shape('it'), id);
        assert.deepEqual(shape(`${id}-compact`), shape('it-compact'), id);
    }
});

const levelsOf = id => Object.fromEntries(
    JSON.parse(read(`layouts/gnome-magic-osk-${id}.json`)).levels.map(l => [l.level, l.rows]));
test('the symbol pages are a grid, with the digits as on a keypad', () => {
    for (const id of VARIANTS) {
        const levels = levelsOf(id);
        for (const name of ['opt', 'opt+shift']) {
            for (const row of levels[name])
                assert.ok(row.every(k => k.width % 2 === 0 && !k.leftOffset), `${id} ${name}`);
        }
        const at = {};
        levels.opt.forEach((row, y) => {
            let x = 0;
            for (const k of row) {
                if (/^[0-9]$/.test(k.strings?.[0] ?? ''))
                    at[k.strings[0]] = [x, y];
                x += k.width;
            }
        });
        const [left, top] = at[7];
        for (const [i, digit] of [...'789456123'].entries())
            assert.deepEqual(at[digit], [left + 2 * (i % 3), top + Math.floor(i / 3)], `${id} ${digit}`);
        assert.deepEqual(at[0], [left + 2, top + 3], `${id} 0`);
    }
});

test('every ASCII character has a key, and every page can hide the keyboard', () => {
    for (const id of VARIANTS) {
        const levels = levelsOf(id);
        const typed = new Set(Object.values(levels).flat(2).map(k => k.strings?.[0]));
        for (let c = 0x20; c < 0x7f; c++)
            assert.ok(typed.has(String.fromCharCode(c)), `${id} ${String.fromCharCode(c)}`);
        for (const [name, rows] of Object.entries(levels))
            assert.ok(rows.flat().some(k => k.action === 'hide'), `${id} ${name}`);
    }
});

test('without the number row the digits are the first variant of the top letters', () => {
    for (const id of VARIANTS.filter(v => v.endsWith('-compact'))) {
        for (const name of ['default', 'shift', 'caps'])
            assert.equal(levelsOf(id)[name][0].map(k => k.strings?.[1] ?? '').join(''), '1234567890', `${id} ${name}`);
    }
});

test('keys that would break the keyboard are rejected', () => {
    for (const key of [
        {strings: 'a'}, {strings: ['']}, {strings: []}, {}, {keyval: 'xyz'}, {keyval: 65},
        {action: 'unknown'}, {action: 'levelSwitch', level: 'missing'}, {action: 'modifier', keyval: '0x61'},
        {strings: ['a'], width: 'two'}, {strings: ['a'], label: 3},
    ])
        assert.notEqual(checkLayout(one(key)), null, JSON.stringify(key));
});

test('invalid structure', () => {
    for (const text of ['{', '{}', '{"levels":[]}', '{"levels":[{"level":"shift","rows":[[]]}]}',
        '{"levels":[{"level":"default","rows":[]}]}', '{"levels":[{"level":"default","rows":[[1]]}]}',
        '{"levels":[{"level":"default","rows":[[]]}]}',
        '{"levels":[{"level":"default","rows":[[{"strings":["a"],"width":0}]]}]}'])
        assert.notEqual(checkLayout(text), null, text);
});

test('error messages name the level and the problem', () => {
    assert.equal(checkLayout(one({strings: 'a'})), 'level default: strings must be a list of non-empty strings');
    assert.equal(checkLayout('{"levels":[]}'), 'no levels');
});
