// SPDX-License-Identifier: GPL-3.0-or-later
// npx eslint@10 .      No dependencies: the rules are listed here instead of coming from @eslint/js.

const gjs = {global: 'readonly', console: 'readonly', TextDecoder: 'readonly', TextEncoder: 'readonly'};
const node = {console: 'readonly', URL: 'readonly', global: 'readonly'};
// scripts evaluated inside the shell (org.gnome.Shell.Eval)
const shellEval = {...gjs, imports: 'readonly', Main: 'readonly', oskTest: 'writable', oskPerf: 'writable',
    oskFmt: 'writable', oskTry: 'writable', oskFind: 'writable', oskTap: 'writable', oskState: 'writable', print: 'readonly'};

export default [
    {ignores: ['dist/', 'compat/', 'node_modules/']},
    {
        files: ['**/*.js', '**/*.mjs'],
        linterOptions: {reportUnusedDisableDirectives: 'error'},
        rules: {
            // errors
            'constructor-super': 'error',
            'getter-return': 'error',
            'no-cond-assign': 'error',
            'no-const-assign': 'error',
            'no-constant-condition': ['error', {checkLoops: false}],
            'no-dupe-args': 'error',
            'no-dupe-class-members': 'error',
            'no-dupe-else-if': 'error',
            'no-dupe-keys': 'error',
            'no-duplicate-case': 'error',
            'no-empty': ['error', {allowEmptyCatch: true}],
            'no-fallthrough': 'error',
            'no-redeclare': 'error',
            'no-self-assign': 'error',
            'no-shadow': 'error',
            'no-this-before-super': 'error',
            'no-undef': 'error',
            'no-unreachable': 'error',
            'no-unsafe-finally': 'error',
            'no-unused-vars': ['error', {argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none'}],
            'no-useless-escape': 'error',
            'use-isnan': 'error',
            'valid-typeof': 'error',
            // style of GNOME Shell
            'arrow-body-style': 'off',
            eqeqeq: 'error',
            'max-len': ['error', {code: 130}],
            'no-implicit-coercion': ['error', {allow: ['!!']}],
            'no-lonely-if': 'error',
            'no-useless-return': 'error',
            'no-var': 'error',
            'prefer-const': 'error',
        },
    },
    {files: ['*.js', 'features/*.js'], languageOptions: {globals: gjs}},
    {files: ['tests/**/*.mjs', 'tests/**/*.js'], languageOptions: {globals: node}},
    {
        files: ['tools/**/*.js'],
        languageOptions: {sourceType: 'script', globals: shellEval},
        rules: {'max-len': 'off'},
    },
    {files: ['tools/chrome-osk/gtk-field.js', 'tools/devkit/keylog.js'], languageOptions: {sourceType: 'module'}},
];
