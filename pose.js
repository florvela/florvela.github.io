/* A 17-keypoint pose figure (COCO layout, as YOLOv8-pose outputs it).
   The wrist closest to the pointer follows it, like the tracker in the UBA thesis. */
(() => {
  const svg = document.getElementById('pose');
  const button = svg.closest('button');
  const papers = document.querySelector('.papers'), posts = document.querySelector('.posts');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NS = 'http://www.w3.org/2000/svg';
  // Ultralytics pose colours (limb_color and kpt_color in ultralytics/utils/plotting.py).
  const C = { head: '#00ff00', arms: '#3399ff', torso: '#ff33ff', legs: '#ff8000' };

  // Keypoint names: l/r are screen left/right.
  const LINKS = [
    ['lAnkle', 'lKnee', 'legs'], ['rAnkle', 'rKnee', 'legs'], ['lKnee', 'lHip', 'legs'], ['rKnee', 'rHip', 'legs'],
    ['lHip', 'rHip', 'torso'], ['lShoulder', 'lHip', 'torso'], ['rShoulder', 'rHip', 'torso'], ['lShoulder', 'rShoulder', 'arms'],
    ['lEar', 'lShoulder', 'head'], ['rEar', 'rShoulder', 'head'], ['lEye', 'lEar', 'head'], ['rEye', 'rEar', 'head'],
    ['lEye', 'rEye', 'head'], ['nose', 'lEye', 'head'], ['nose', 'rEye', 'head'],
    ['lShoulder', 'lElbow', 'arms'], ['rShoulder', 'rElbow', 'arms'], ['lElbow', 'lWrist', 'arms'], ['rElbow', 'rWrist', 'arms'],
  ];
  const JOINTS = {
    lAnkle: 'legs', rAnkle: 'legs', lKnee: 'legs', rKnee: 'legs', lHip: 'legs', rHip: 'legs',
    lShoulder: 'arms', rShoulder: 'arms', lElbow: 'arms', rElbow: 'arms', lWrist: 'arms', rWrist: 'arms',
    lEar: 'head', rEar: 'head', lEye: 'head', rEye: 'head', nose: 'head',
  };

  const add = (tag, attrs) => {
    const el = document.createElementNS(NS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return svg.appendChild(el);
  };
  add('rect', { class: 'hit', x: 70, y: 40, width: 160, height: 660 });
  const line = (width, colour) => LINKS.map(([, , part]) =>
    add('line', { 'stroke-width': width, 'stroke-linecap': 'round', stroke: colour || C[part] }));
  const casing = line(27, '#030408');
  const halo = Object.keys(JOINTS).map(() => add('circle', { r: 17, fill: '#030408' }));
  const limbs = line(13);
  const dots = Object.values(JOINTS).map(part => add('circle', { r: 12, fill: C[part] }));

  const REST = { hipX: 0, hipY: 0, lean: 0, headX: 0, headY: 0, lx: 76, ly: 384, rx: 224, ry: 18, lKnee: 0, rKnee: 0, slide: 0, fold: 1, lBend: -1, rBend: 1 };
  const now = { ...REST };
  const speed = Object.fromEntries(Object.keys(REST).map(k => [k, 0]));
  let pointer = null, dance = 0, born = performance.now(), last = 0, running = false;

  // Two-bone arm at full length. The wrist follows the target; the elbow folds to make it fit.
  const BONE = 100;
  function arm(shoulder, wrist, side, fold, bendTo) {
    const dx = wrist.x - shoulder.x, dy0 = wrist.y - shoulder.y;
    const tall = Math.sqrt(Math.max(0, 4 * BONE * BONE - dx * dx));
    const cx = Math.max(-2 * BONE, Math.min(2 * BONE, dx)), dy = Math.max(-tall, Math.min(tall, dy0));
    const d = Math.hypot(cx, dy) || 1;
    const bone = Math.max(d / 2, Math.min(BONE, d * fold));
    const bend = Math.sqrt(Math.max(0, bone * bone - d * d / 4)) * bendTo;
    return [
      { x: shoulder.x + cx / 2 - side * dy / d * bend, y: shoulder.y + dy / 2 + side * cx / d * bend },
      { x: shoulder.x + cx, y: shoulder.y + dy },
    ];
  }

  function joints(p) {
    const at = (x, y) => ({ x, y });
    const step = p.slide, hx = 150 + step + p.hipX, hy = 405 + p.hipY, sx = hx + p.lean, sy = hy - 215;
    const k = {
      lHip: at(hx - 34, hy), rHip: at(hx + 34, hy),
      lShoulder: at(sx - 48, sy - p.lean * .12), rShoulder: at(sx + 48, sy + p.lean * .12),
      lAnkle: at(104 + step, 692), rAnkle: at(196 + step, 692),
      lKnee: at((hx - 34 + 104 + step) / 2 - 10 - p.lKnee, (hy + 692) / 2), rKnee: at((hx + 34 + 196 + step) / 2 + 10 + p.rKnee, (hy + 692) / 2),
    };
    const fx = sx + p.lean * .3 + p.headX, fy = sy - 78 + p.headY;
    k.nose = at(fx, fy);
    k.lEye = at(fx - 21 - p.headX * .15, fy - 30); k.rEye = at(fx + 21 - p.headX * .15, fy - 30);
    k.lEar = at(fx - 50 - p.headX * .7, fy - 16); k.rEar = at(fx + 50 - p.headX * .7, fy - 16);
    [k.lElbow, k.lWrist] = arm(k.lShoulder, at(p.lx, p.ly), -1, p.fold, p.lBend);
    [k.rElbow, k.rWrist] = arm(k.rShoulder, at(p.rx, p.ry), 1, p.fold, p.rBend);
    return k;
  }

  function goal(t) {
    const g = { ...REST };
    if (dance > t) {
      const left = (dance - t) / 1000, amp = Math.min(1, left / .6), b = t / 1000 * Math.PI * 2 * .95;
      const s = Math.sin(b), c = Math.cos(b);
      g.fold = 1 - .37 * amp; g.lBend = 1;
      g.hipX = 24 * s * amp; g.hipY = 16 * Math.abs(c) * amp; g.lean = -26 * s * amp;
      g.headX = 9 * s * amp; g.lKnee = Math.max(0, -s) * 26 * amp; g.rKnee = Math.max(0, s) * 26 * amp;
      g.lx = 76 + (-34 - 30 * c) * amp; g.ly = 384 + (-190 + 130 * s) * amp;
      g.rx = 224 + (34 + 30 * c) * amp; g.ry = 18 + (160 + 130 * s) * amp;
    } else if (pointer) {
      const m = svg.getScreenCTM();
      if (m) {
        const x = (pointer.x - m.e) / m.a, y = (pointer.y - m.f) / m.d;
        const side = x < 150 ? 'l' : 'r';
        const pull = Math.max(-1, Math.min(1, (x - 150) / 200));
        // Step aside to make room, then reach out. The wrist follows the cursor's height
        // and stops where the text columns start.
        const edge = (el, prop) => (el.getBoundingClientRect()[prop] - m.e) / m.a;
        const min = Math.min(40, edge(papers, 'right') - 8), left = edge(posts, 'left');
        const max = left > 150 ? Math.max(260, left + 8) : 300;
        g.slide = -38 * pull;
        g.lean = 8 * pull;
        g.headX = 13 * pull; g.headY = Math.max(-6, Math.min(9, (y - 110) / 40));
        g.lx = 98 + g.slide; g.rx = 202 + g.slide; g.ry = 384; g.rBend = -1;
        g[side + 'x'] = Math.max(min, Math.min(max, x)); g[side + 'y'] = y;
        g[side + 'Bend'] = y > 340 ? -1 : 1; // elbow drops when pointing out or up, opens out when pointing down
        g.fold = .57;
      }
    }
    return g;
  }

  function draw(t) {
    const k = joints(now), names = Object.keys(JOINTS), age = still ? 1e9 : t - born;
    names.forEach((n, i) => {
      const s = Math.max(0, Math.min(1, (age - i * 35) / 160));
      for (const el of [halo[i], dots[i]]) {
        el.setAttribute('cx', k[n].x); el.setAttribute('cy', k[n].y);
        el.style.opacity = s;
      }
    });
    LINKS.forEach(([a, b], i) => {
      const s = Math.max(0, Math.min(1, (age - 420 - i * 35) / 260));
      for (const el of [casing[i], limbs[i]]) {
        el.setAttribute('x1', k[a].x); el.setAttribute('y1', k[a].y);
        el.setAttribute('x2', k[a].x + (k[b].x - k[a].x) * s); el.setAttribute('y2', k[a].y + (k[b].y - k[a].y) * s);
        el.style.opacity = s ? 1 : 0;
      }
    });
  }

  function frame(t) {
    const dt = Math.min(.032, (t - last) / 1000 || .016); last = t;
    const g = goal(t);
    let motion = 0;
    for (const key in now) {
      speed[key] += ((g[key] - now[key]) * 130 - speed[key] * 17) * dt; // damped spring
      now[key] += speed[key] * dt;
      motion += Math.abs(speed[key]) + Math.abs(g[key] - now[key]);
    }
    draw(t);
    // Rest once settled, so the page is idle when nobody is moving.
    if (motion > .5 || dance > t || t - born < 1600) requestAnimationFrame(frame); else running = false;
  }
  function wake() {
    if (still || running) return;
    running = true; last = performance.now(); requestAnimationFrame(frame);
  }

  draw(performance.now());
  if (still) { button.disabled = true; return; }

  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { pointer = { x: e.clientX, y: e.clientY }; wake(); } }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { pointer = null; wake(); });
  addEventListener('scroll', () => { if (pointer) wake(); }, { passive: true });
  // Keyboard users get the same reaction: the figure points at the focused link.
  addEventListener('focusin', e => {
    if (e.target === button || !e.target.matches(':focus-visible')) return;
    const r = e.target.getBoundingClientRect();
    pointer = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; wake();
  });
  button.addEventListener('click', () => { dance = performance.now() + 4200; wake(); });
  dance = born + 4200;
  wake();
})();
