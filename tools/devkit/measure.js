// Measures the allocation of the keys of the current page, row by row (physical pixels).
(() => {
    const kb = Main.keyboard._keyboard;
    const page = kb._currentPage;
    const lm = page.layout_manager;
    const rows = {};
    for (const key of page.get_children()) {
        const top = lm.get_child_meta(page, key).top_attach;
        const b = key.keyButton;
        const a = key.allocation;
        const label = b.get_label?.() || key._icon?.icon_name?.replace(/-symbolic$/, '') || '?';
        (rows[top] ??= []).push(`${label}:${Math.round(a.x1)}+${Math.round(a.x2 - a.x1)}[c${lm.get_child_meta(page, key).left_attach}w${lm.get_child_meta(page, key).width}]`);
    }
    const ac = kb._aspectContainer.allocation;
    return {ratio: page.getRatio(), aspect: [Math.round(ac.x1), Math.round(ac.x2), Math.round(ac.y2 - ac.y1)], rows};
})()
