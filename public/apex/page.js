// The system that Apex runs on in a web page: files in memory, a clock, and a
// window that is a canvas with an unseen text field over it.

const [OK, BADF, NOENT] = [0, 8, 44];
/** Of the window, in the units that it is laid out in. */
const WIDTH = 680;

/**
 * Start Apex, which `wasm` is a compiled module of, on `canvas`, with the keys
 * that `input` gets.
 *
 * `files` are all there are, by path without the first `/`, as text or bytes:
 *   apps       the name of each app
 *   icons      pictures of Apex and of each app, 52 pixels a side,
 *              premultiplied BGRA
 *   windows    the app and the title of each open window, with a tab between
 *   home/...   as on Linux: `.config/apex/config.toml`, and `scripts/`
 *
 * `did(what)` is told what Apex would have done, `run(path)` gives what a
 * script prints, `hide()` is called when the window goes, and `read(text)` has
 * what a reader of the screen should say.
 */
export async function start({ wasm, files, canvas, input, font, did, run, hide, read }) {
  const utf8 = new TextEncoder(), text = new TextDecoder();
  const encoded = data => typeof data === 'string' ? utf8.encode(data) : data;
  const disk = new Map(Object.entries(files).map(([path, data]) => [path, encoded(data)]));
  const open = new Map();
  let apex, memory, last = 3;
  // It moves when Apex asks for more.
  const view = () => memory?.buffer === apex.memory.buffer ? memory : memory = new DataView(apex.memory.buffer);
  const bytes = (at, length) => new Uint8Array(apex.memory.buffer, at, length);
  const string = (at, length) => text.decode(bytes(at, length));
  const parts = (list, count) => Array.from({ length: count }, (_, i) =>
    bytes(view().getUint32(list + i * 8, true), view().getUint32(list + i * 8 + 4, true)));
  const number = (at, n) => { view().setUint32(at, n, true); return OK; };
  const inside = path => path && path !== '.' ? `${path}/` : '';
  // Paths are given from the folder that `fd` is.
  const path = (fd, at, length) => inside(open.get(fd)?.path) + string(at, length);
  const isFolder = path => [...disk.keys()].some(file => file.startsWith(inside(path)));
  const about = (file, to) => {
    if (!disk.has(file) && !isFolder(file)) return NOENT;
    bytes(to, 64).fill(0);
    view().setUint8(to + 16, disk.has(file) ? 4 : 3);
    view().setBigUint64(to + 32, BigInt(disk.get(file)?.length ?? 0), true);
    return OK;
  };

  // As much of WASI, preview 1, as Rust asks for.
  const wasi = {
    args_sizes_get: (count, size) => number(count, 0) || number(size, 0),
    args_get: () => OK,
    environ_sizes_get: (count, size) => number(count, 1) || number(size, 11),
    environ_get: (list, to) => { bytes(to, 11).set(utf8.encode('HOME=/home\0')); return number(list, to); },
    clock_time_get: (id, _, to) => {
      view().setBigUint64(to, BigInt(Math.round((id ? performance.now() : Date.now()) * 1e6)), true);
      return OK;
    },
    random_get: (to, length) => { crypto.getRandomValues(bytes(to, length)); return OK; },
    sched_yield: () => OK,
    proc_exit: code => { throw new Error(`Apex ended: ${code}`); },
    fd_prestat_get: (fd, to) => fd === 3 ? number(to, 0) || number(to + 4, 1) : BADF,
    fd_prestat_dir_name: (_, to) => { bytes(to, 1)[0] = 47; return OK; },
    fd_fdstat_get: (fd, to) => {
      bytes(to, 24).fill(255);
      number(to, fd < 3 ? 2 : fd === 3 || !disk.has(open.get(fd).path) ? 3 : 4);
      return OK;
    },
    fd_filestat_get: (fd, to) => about(open.get(fd)?.path ?? '', to),
    path_filestat_get: (fd, _follow, at, length, to) => about(path(fd, at, length), to),
    path_open: (fd, _follow, at, length, how, _rights, _later, _mode, to) => {
      const [CREATE, CLEAR] = [1, 8], file = path(fd, at, length);
      if (how & CREATE && !disk.has(file) || how & CLEAR) disk.set(file, new Uint8Array());
      if (!disk.has(file) && !isFolder(file)) return NOENT;
      open.set(++last, { path: file, at: 0 });
      return number(to, last);
    },
    fd_close: fd => { open.delete(fd); return OK; },
    fd_seek: (fd, offset, from, to) => {
      const file = open.get(fd);
      file.at = Number(offset) + [0, file.at, disk.get(file.path).length][from];
      view().setBigUint64(to, BigInt(file.at), true);
      return OK;
    },
    fd_read: (fd, list, count, to) => {
      const file = open.get(fd), start = file.at;
      for (const part of parts(list, count)) {
        const some = disk.get(file.path).subarray(file.at, file.at + part.length);
        part.set(some);
        file.at += some.length;
      }
      return number(to, file.at - start);
    },
    fd_write: (fd, list, count, to) => {
      const file = open.get(fd), some = parts(list, count);
      const length = some.reduce((sum, part) => sum + part.length, 0);
      if (!file) console.log(some.map(part => text.decode(part)).join(''));
      else {
        const old = disk.get(file.path), data = new Uint8Array(Math.max(old.length, file.at + length));
        data.set(old);
        for (const part of some) { data.set(part, file.at); file.at += part.length; }
        disk.set(file.path, data);
      }
      return number(to, length);
    },
    fd_readdir: (fd, to, room, from, used) => {
      const folder = inside(open.get(fd).path);
      const names = [...disk.keys()].filter(p => p.startsWith(folder)).map(p => p.slice(folder.length).split('/'));
      const list = [...new Map(names.map(([name, ...below]) => [name, below.length ? 3 : 4]))];
      let at = 0;
      for (const [i, [name, kind]] of list.entries()) {
        if (i < from) continue;
        const entry = new DataView(new ArrayBuffer(24)), called = utf8.encode(name);
        entry.setBigUint64(0, BigInt(i + 1), true);
        entry.setUint32(16, called.length, true);
        entry.setUint8(20, kind);
        for (const part of [new Uint8Array(entry.buffer), called]) {
          bytes(to + at, room - at).set(part.subarray(0, room - at));
          at = Math.min(room, at + part.length);
        }
      }
      return number(used, at);
    },
    // Folders are there once something is in them, and nothing is a link.
    path_create_directory: () => OK,
    path_readlink: () => NOENT,
    path_unlink_file: (fd, at, length) => disk.delete(path(fd, at, length)) ? OK : NOENT,
  };

  const paint = canvas.getContext('2d');
  const pictures = new Map();
  const hex = color => `#${(color >>> 0).toString(16).padStart(8, '0')}`;
  const letters = (size, bold) => { paint.font = `${bold ? 600 : 400} ${size}px ${font}`; };
  const shape = (x, y, width, height, radius) => {
    paint.beginPath();
    paint.roundRect(x, y, width, height, radius);
  };
  const page = {
    begin(width, height, scale, background) {
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      paint.setTransform(1, 0, 0, 1, 0, 0);
      paint.clearRect(0, 0, width, height);
      paint.fillStyle = hex(background);
      paint.fillRect(0, 0, width, height);
      paint.setTransform(scale, 0, 0, scale, 0, 0);
      paint.imageSmoothingQuality = 'high';
    },
    fill(x, y, width, height, radius, color) {
      paint.fillStyle = hex(color);
      shape(x, y, width, height, radius);
      paint.fill();
    },
    stroke(x, y, width, height, radius, color) {
      paint.strokeStyle = hex(color);
      shape(x, y, width, height, radius);
      paint.stroke();
    },
    clip(x, y, width, height) {
      paint.save();
      shape(x, y, width, height, 0);
      paint.clip();
    },
    unclip: () => paint.restore(),
    picture(id, bgra, side) {
      const from = bytes(bgra, side * side * 4), image = new ImageData(side, side), to = image.data;
      for (let i = 0; i < from.length; i += 4) {
        const alpha = to[i + 3] = from[i + 3];
        for (let c = 0; c < 3; c++) to[i + c] = alpha && from[i + 2 - c] * 255 / alpha;
      }
      const drawing = Object.assign(document.createElement('canvas'), { width: side, height: side });
      drawing.getContext('2d').putImageData(image, 0, 0);
      pictures.set(id, drawing);
    },
    image(id, x, y, side, alpha) {
      paint.globalAlpha = alpha;
      paint.drawImage(pictures.get(id), x, y, side, side);
      paint.globalAlpha = 1;
    },
    forget: () => pictures.clear(),
    measure(at, length, size, bold, ink) {
      letters(size, bold);
      const m = paint.measureText(string(at, length));
      [-m.actualBoundingBoxLeft, m.actualBoundingBoxRight, m.actualBoundingBoxAscent, m.actualBoundingBoxDescent]
        .forEach((n, i) => view().setFloat32(ink + i * 4, n, true));
      return m.width;
    },
    text(at, length, size, bold, right, x, foot, width, color) {
      let line = string(at, length);
      letters(size, bold);
      if (paint.measureText(line).width > width) {
        const chars = [...line];
        while (chars.length && paint.measureText(line).width > width) {
          chars.pop();
          line = `${chars.join('').trimEnd()}…`;
        }
      }
      const wide = paint.measureText(line).width;
      paint.fillStyle = hex(color);
      paint.fillText(line, right ? x - wide : x, foot);
      return wide;
    },
    hide() { shown = false; hide(); },
    did: (at, length) => did(string(at, length)),
    open: (at, length) => window.open(string(at, length), '_blank', 'noopener'),
    copy(at, length) {
      const copied = string(at, length);
      navigator.clipboard?.writeText(copied).catch(() => {});
      // Once Apex is done with the key that did this.
      queueMicrotask(() => { say(copied); apex.copied(); });
    },
    run: (at, length) => { disk.set('printed', utf8.encode(run(string(at, length)))); },
    read: (at, length) => read(string(at, length)),
  };

  apex = (await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: wasi, page })).exports;
  apex._start();

  let shown = false, caret = true, blink;
  const focused = () => document.activeElement === input;
  const say = what => {
    what = utf8.encode(what);
    // First, as it may move the memory.
    const to = apex.say(what.length);
    bytes(to, what.length).set(what);
  };
  const draw = () => {
    const { width } = canvas.getBoundingClientRect();
    if (shown && width) apex.draw(true, width / WIDTH * devicePixelRatio, caret && focused());
  };
  const changed = () => {
    clearInterval(blink);
    if (!shown) return apex.dismissed();
    caret = true;
    if (focused()) blink = setInterval(() => { caret = !caret; draw(); }, 530);
    draw();
    apex.tell();
  };
  const show = () => { shown = true; apex.summon(); changed(); };
  const press = (key, ctrl = false, shift = false) => { say(key); apex.press(ctrl, shift); changed(); };
  const type = what => { say(what); apex.typed(); changed(); };

  // Something always stands in the field, or a phone would not tell of a
  // letter that is deleted.
  const KEPT = '\u200b';
  const taken = () => { const typed = input.value; input.value = KEPT; return typed; };
  taken();
  input.addEventListener('input', e => {
    if (e.isComposing) return;
    const typed = taken();
    if (!shown) show();
    if (!typed.includes(KEPT)) press('Backspace');
    if (typed.replace(KEPT, '')) type(typed.replace(KEPT, ''));
  });
  input.addEventListener('compositionend', () => type(taken().replace(KEPT, '')));
  input.addEventListener('paste', e => {
    e.preventDefault();
    say(e.clipboardData.getData('text').slice(0, 4096));
    apex.pasted();
    changed();
  });
  const KEYS = /^(Escape|Enter|Backspace|Delete|Home|End|Page(Up|Down)|Arrow(Up|Down|Left|Right))$/;
  input.addEventListener('keydown', e => {
    const ctrl = e.ctrlKey || e.metaKey;
    // Tab goes on through the page, unless there is something here for it.
    const known = KEYS.test(e.key) || e.key === 'Tab' && apex.tabs() || ctrl && /^[ackx]$/i.test(e.key);
    if (!shown || !known || e.altKey || e.isComposing) return;
    e.preventDefault();
    press(e.key, ctrl, e.shiftKey);
  });
  input.addEventListener('focus', changed);
  input.addEventListener('blur', changed);

  const spot = e => {
    const { left, top, width } = canvas.getBoundingClientRect();
    return [e.clientX - left, e.clientY - top].map(n => n * WIDTH / width);
  };
  canvas.addEventListener('pointermove', e => { if (apex.moved(...spot(e))) draw(); });
  canvas.addEventListener('pointerdown', e => {
    if (apex.pressed(...spot(e))) { canvas.setPointerCapture(e.pointerId); draw(); }
  });
  canvas.addEventListener('click', e => {
    input.focus({ preventScroll: true });
    apex.released(...spot(e), e.shiftKey);
    changed();
  });
  canvas.addEventListener('wheel', e => {
    // Once the list has ended, the page scrolls on.
    if (apex.wheel(e.deltaY)) { e.preventDefault(); draw(); }
  }, { passive: false });
  new ResizeObserver(draw).observe(canvas);

  return {
    show, draw, press, type,
    copied: what => { say(what); apex.copied(); },
    /** Start over, with an empty query. */
    clear: () => { apex.dismissed(); show(); },
    /**
     * How long Apex takes to answer what was typed, in µs, or nothing under an
     * open panel. The mean of many, as the clock of a page is coarse.
     */
    time() {
      let count = 0, passed;
      const start = performance.now();
      do { if (!apex.again()) return; count++; } while ((passed = performance.now() - start) < 5);
      return passed / count * 1000;
    },
  };
}
