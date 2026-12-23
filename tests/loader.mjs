// Replaces the GNOME Shell imports (gi://, resource://) with stubs and treats the sources as ES modules.

const STUBS = [
    [/^gi:\/\/(\w+)/, m => `gi-any.mjs?${m[1]}`],
    [/\/extensions\/(extension|prefs)\.js$/, () => 'extension.mjs'],
    [/\/ui\/main\.js$/, () => 'main.mjs'],
    [/\/ui\/keyboard\.js$/, () => 'keyboard.mjs'],
    [/\/ui\/panelMenu\.js$/, () => 'gi-any.mjs?PanelMenu'],
];

export async function resolve(specifier, context, next) {
    if (specifier.startsWith('gi://') || specifier.startsWith('resource://')) {
        for (const [re, stub] of STUBS) {
            const m = specifier.match(re);
            if (m)
                return {url: new URL(`./stubs/${stub(m)}`, import.meta.url).href, shortCircuit: true};
        }
    }
    return next(specifier, context);
}

export async function load(url, context, next) {
    return next(url, url.endsWith('.js') ? {...context, format: 'module'} : context);
}
