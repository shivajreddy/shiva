// What moves on the page of Apex. Its launchers are Apex itself, by way of
// page.js; what they find here are samples.
import { start } from '/apex/page.js';

const all = (selector, from = document) => [...from.querySelectorAll(selector)];
const one = (selector, from = document) => from.querySelector(selector);
const wait = ms => new Promise(done => setTimeout(done, ms));
const still = matchMedia('(prefers-reduced-motion: reduce)');

for (const button of all('.cmd button')) button.onclick = async () => {
  await navigator.clipboard.writeText(one('code', button.parentElement).textContent);
  button.textContent = 'copied';
  setTimeout(() => { button.textContent = 'copy'; }, 1500);
};

const REPOSITORY = 'https://github.com/shivrdy/apex';
const APPS = 'Books|Browser|Calendar|Camera|Chat|Clock|Code Editor|Files|Mail|Maps|Music|Notes|Paint|Photos|Podcasts|Tasks|Terminal|Text Editor|Videos|Weather';
const WINDOWS = [
  ['Code Editor', 'fuzzy.rs, apex'], ['Terminal', 'cargo test --release'], ['Browser', 'Apex on GitHub'],
  ['Mail', 'Inbox, 3 unread'], ['Notes', 'Ideas for the weekend'], ['Files', 'Downloads'],
];
const COPIED = [
  'Paris, 48.8566 N, 2.3522 E', 'fn main() {\n    println!("hello");\n}', '#7FB4FF',
  'See you at 9 in front of the station', 'https://shiva.computer/apex',
];
const CONFIG = `
[general]
website_icons = false
[appearance]
theme = 'dark'
[plugins]
clipboard = true
[quicklinks.github]
name = 'Search GitHub'
link = 'https://github.com/search?q={argument name="query"}'
[quicklinks.wikipedia]
name = 'Search Wikipedia'
link = 'https://en.wikipedia.org/w/index.php?search={argument name="topic"}'
[quicklinks.map]
name = 'Search the Map'
link = 'https://www.openstreetmap.org/search?query={argument name="place"}'
[quicklinks.apex]
name = 'Apex on GitHub'
link = '${REPOSITORY}'
[aliases]
gh = 'github'
wiki = 'wikipedia'
sw = 'windows:switch'
[pinned]
1 = 'search/Notes'
2 = 'windows/windows:switch'
`;
const rows = (...lines) => lines.map(line => line.join('\t')).join('\n');
const PRINTED = {
  'Pull Requests.sh': rows(
    ['Answer sums with units in them', '#48', `${REPOSITORY}/pulls`],
    ['Read the clipboard on KDE too', '#47', `${REPOSITORY}/pulls`],
    ['Draw only what has changed', '#45', `${REPOSITORY}/pulls`],
    ['Find apps by their first letters', '#41', `${REPOSITORY}/pulls`]),
  'Containers.py': rows(
    ['web', 'Up 3 hours', '4f1c2a'], ['postgres', 'Up 3 hours', '9be017'],
    ['redis', 'Up 2 days', 'c03d5e'], ['worker', 'Exited (1)', '77a9f0']),
};

/** The icons of Apex and of the apps, one under the other, as Apex has them: 52 pixels a side, premultiplied BGRA. */
async function icons() {
  const [apex, apps] = await Promise.all(['icon.webp', 'apps.svg'].map(async file => {
    const image = new Image();
    image.src = `/apex/${file}`;
    await image.decode();
    return image;
  }));
  const [width, below] = [52, 52 * APPS.split('|').length], height = width + below;
  const paint = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
  paint.imageSmoothingQuality = 'high';
  paint.drawImage(apex, 0, 0, width, width);
  paint.drawImage(apps, 0, width, width, below);
  const { data } = paint.getImageData(0, 0, width, height);
  const bgra = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) bgra[i + c] = data[i + 2 - c] * data[i + 3] / 255;
    bgra[i + 3] = data[i + 3];
  }
  return bgra;
}

const program = WebAssembly.compileStreaming(fetch('/apex/apex.wasm'));
const pictures = icons().catch(() => new Uint8Array());

/** Apex in `box`, which plays what each tab of `tabs` has it do. How long it takes to answer goes into `took`. */
async function launcher(box, tabs, scenes, took) {
  const [canvas, input, gone, said] = ['canvas', 'input', '.gone', '.said'].map(part => one(part, box));
  const font = getComputedStyle(document.body).fontFamily;
  await document.fonts.load(`15px ${font}`).catch(() => {});
  let playing = 0, timing;
  const apex = await start({
    wasm: await program, canvas, input, font,
    files: {
      apps: APPS.replaceAll('|', '\n'), icons: await pictures, windows: rows(...WINDOWS),
      'home/.config/apex/config.toml': CONFIG,
      ...Object.fromEntries(Object.keys(PRINTED).map(name => [`home/scripts/${name}`, '# apex: list'])),
      'home/scripts/Back Up.sh': '',
    },
    run: path => PRINTED[path.split('/').pop()] ?? '',
    did: what => { gone.firstChild.textContent = `${what[0].toUpperCase()}${what.slice(1)}. `; },
    hide: () => { box.dataset.gone = ''; },
    read: text => { said.textContent = text; },
  });
  for (const text of COPIED) apex.copied(text);

  const show = () => { delete box.dataset.gone; gone.firstChild.textContent = 'Apex is out of the way. '; };
  const time = () => {
    clearTimeout(timing);
    timing = setTimeout(() => {
      const time = took && apex.time();
      if (time) took.textContent = `${Math.max(1, Math.round(time))} µs`;
    }, 400);
  };
  // Typed as by hand, and cut short by whoever types for real.
  const play = async scene => {
    const mine = ++playing;
    show();
    apex.clear();
    for (const step of scene) {
      for (const letter of step === 'Enter' ? [] : step) {
        if (!still.matches) await wait(55);
        if (mine !== playing) return;
        letter === '\v' ? apex.press('k', true) : apex.type(letter);
      }
      if (step === 'Enter') {
        if (!still.matches) await wait(260);
        if (mine !== playing) return;
        apex.press('Enter');
      }
    }
    time();
  };
  const stop = () => { playing++; if ('gone' in box.dataset) { show(); apex.clear(); } time(); };
  input.addEventListener('keydown', stop, true);
  input.addEventListener('beforeinput', stop, true);
  canvas.addEventListener('pointerdown', stop, true);
  gone.addEventListener('click', () => { stop(); input.focus({ preventScroll: true }); });
  for (const tab of all('input', tabs)) tab.addEventListener('change', () => play(scenes[tab.value]));

  apex.show();
  box.dataset.on = '';
  return { play, input };
}

const hero = one('#launcher');
const { input } = await launcher(hero, one('#try-tabs'), {
  search: ['te'], sums: ['5 ft 3 in in cm'], links: ['gh ', 'wayland'], clipboard: ['clip', 'Enter'],
  windows: ['switch', 'Enter'], actions: ['mu\v'], settings: ['settings', 'Enter'],
}, one('.took'));
// Whoever just starts typing means the launcher, while it is there to see.
addEventListener('keydown', e => {
  const typing = e.key.length === 1 && !/[ '/]/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey;
  const { top, bottom } = hero.getBoundingClientRect();
  if (typing && document.activeElement === document.body && top > -200 && bottom < innerHeight + 200) input.focus({ preventScroll: true });
});

const example = one('#example');
new IntersectionObserver(async ([seen], observer) => {
  if (!seen.isIntersecting) return;
  observer.disconnect();
  const tabs = one('#example-tabs');
  const scenes = { pulls: ['pull', 'Enter'], containers: ['cont', 'Enter'], config: ['gh ', 'wayland'] };
  const { play } = await launcher(example, tabs, scenes);
  play(scenes[one(':checked', tabs).value]);
}, { rootMargin: '300px' }).observe(example);
