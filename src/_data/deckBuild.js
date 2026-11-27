// Build stamp appended to deck CSS/JS URLs so browsers never pair new slides with a cached stylesheet.
export default () => Date.now().toString(36);
