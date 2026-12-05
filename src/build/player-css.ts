export const PLAYER_CSS = `
:root { --bg: #fbfaf7; --fg: #1d1c1a; --muted: #6b675f; --line: #d9d4c7; --accent: #7a3e12; --card: #ffffff; color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { --bg: #161514; --fg: #ece8df; --muted: #a39d90; --line: #3a3732; --accent: #e0a06a; --card: #1f1e1c; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 18px/1.6 Georgia, "Iowan Old Style", "Palatino Linotype", serif; }
#app { max-width: 42rem; margin: 0 auto; padding: 0 1rem 4rem; }
header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .5rem; border-bottom: 1px solid var(--line); padding: 1rem 0 .5rem; }
header h1 { font-size: 1.2rem; margin: 0; }
nav { display: flex; flex-wrap: wrap; gap: .4rem; }
nav button { font-size: .8rem; }
button { font: inherit; font-size: .95rem; color: var(--fg); background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: .45rem .8rem; cursor: pointer; }
button:hover:not(:disabled) { border-color: var(--accent); }
button:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
button:disabled { opacity: .45; cursor: not-allowed; }
button.primary { background: var(--accent); color: var(--bg); border-color: var(--accent); }
button[aria-pressed="true"] { border-color: var(--accent); }
.number { font-size: 2.4rem; text-align: center; margin: 1.5rem 0 .5rem; color: var(--accent); }
.number small { display: block; font-size: .8rem; color: var(--muted); font-family: ui-monospace, monospace; }
.notes { border-left: 3px solid var(--line); padding-left: .8rem; color: var(--muted); font-size: .9rem; }
.notes p { margin: .2rem 0; }
.effects { list-style: none; padding: .5rem .8rem; border: 1px dashed var(--line); border-radius: 6px; font-style: italic; }
.exits { display: flex; flex-direction: column; gap: .6rem; margin-top: 1.5rem; }
.exits .choice { text-align: left; }
.exits p { margin: 0; }
.end { font-size: 1.3rem; text-align: center; color: var(--accent); }
.ref { color: var(--accent); font-weight: bold; }
img.spot { max-width: 100%; height: auto; display: block; margin: 1rem auto; }
figure.plate { margin: 1rem 0; text-align: center; }
figure.plate img { max-width: 100%; height: auto; }
figcaption { font-size: .85rem; color: var(--muted); }
table { border-collapse: collapse; }
table.enemies { width: 100%; }
th, td { text-align: left; padding: .25rem .6rem; border-bottom: 1px solid var(--line); }
tr.current td { font-weight: bold; }
#sheet, .debug { margin-top: 2rem; padding: 1rem; border: 1px solid var(--line); border-radius: 8px; background: var(--card); font-size: .9rem; }
#sheet h2, .debug h2 { margin-top: 0; font-size: 1rem; }
.debug textarea { width: 100%; font: 12px/1.4 ui-monospace, monospace; }
fieldset { border: 1px solid var(--line); border-radius: 6px; margin: 1rem 0; }
fieldset label { display: block; }
form.dice input, fieldset.dice input { width: 3.5rem; margin-right: .4rem; font: inherit; }
dialog.modal { max-width: 36rem; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--fg); }
.front h2 { font-size: 1.3rem; }
`;
