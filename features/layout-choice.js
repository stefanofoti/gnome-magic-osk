// SPDX-License-Identifier: GPL-3.0-or-later
// Built-in layout for an input source. No imports: the module can be tested in Node too.

// XKB layouts with a built-in layout of their language; every other one gets US English
const BY_XKB_LAYOUT = new Map([
    ['it', 'it'],
    ['de', 'de'], ['at', 'de'], ['ch', 'de'],
    ['es', 'es'], ['latam', 'es'],
    ['pt', 'pt'], ['br', 'pt'],
    ['fr', 'fr'], ['ca', 'fr'],
]);
// variants of those layouts that are for another language
const BY_XKB_VARIANT = new Map([['ch+fr', 'fr'], ['ch+fr_nodeadkeys', 'fr'], ['ch+fr_mac', 'fr'], ['ca+eng', 'us']]);

/** xkbId: XKB layout of the source, with its variant if any ('it', 'it+nodeadkeys', 'us'…); undefined without sources. */
export const automaticLayout = xkbId =>
    `gnome-magic-osk-${BY_XKB_VARIANT.get(xkbId) ?? BY_XKB_LAYOUT.get(xkbId?.split('+')[0]) ?? 'us'}`;

/** Name of the variant without the number row: a layout of its own, with the same keys in one row less. */
export const compactLayout = name => name.endsWith('-compact') ? name : `${name}-compact`;
