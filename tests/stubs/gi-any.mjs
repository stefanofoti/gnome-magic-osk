// An object that accepts any access, call or `new`; as a number it is 0. Tests that need a precise value
// assign it (assignments are kept).
const make = () => {
    const values = new Map();
    const proxy = new Proxy(function () {}, {
        get(_t, key) {
            if (key === Symbol.toPrimitive)
                return () => 0;
            if (key === 'then')
                return undefined;
            if (!values.has(key))
                values.set(key, make());
            return values.get(key);
        },
        set(_t, key, value) {
            values.set(key, value);
            return true;
        },
        apply: () => make(),
        construct: () => make(),
    });
    return proxy;
};

export default make();
