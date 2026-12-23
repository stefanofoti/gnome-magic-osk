// Defines globalThis.oskTap(...names): "taps" the keys of the current page by label (or icon name without
// -symbolic), emitting 'clicked' on the button as a real tap does.
(() => {
    globalThis.oskFind = name => {
        const kb = Main.keyboard._keyboard;
        return kb._currentPage.get_children().find(k =>
            k.keyButton.get_label() === name ||
            k._icon?.icon_name === `${name}-symbolic`);
    };
    globalThis.oskTap = (...names) => names.map(n => {
        const k = oskFind(n);
        if (!k) return `${n}:?`;
        k.keyButton.emit('clicked', 1);
        return n;
    });
    globalThis.oskState = () => {
        const kb = Main.keyboard._keyboard;
        return {mods: [...kb._modifiers].map(v => v.toString(16)), level: Object.entries(kb._layers).find(([, l]) => l === kb._currentPage)?.[0]};
    };
    return 'ok';
})()
