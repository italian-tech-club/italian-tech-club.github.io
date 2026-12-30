import React, { useEffect, useRef, useState } from 'react';

// Every member role as an ingredient: tipped in from above, there to be thrown
// around, and sorted into a bar chart on request.

export const INGREDIENTS = {
  engineer: { label: 'engineers', skin: '#a9c43f', draw: (c) => { dot(c, 0.1, -0.05, 0.34, '#ce2b37'); } },
  founder: { label: 'founders', skin: '#e23a3a', draw: (c) => { star(c, '#0b5d33'); } },
  investor: { label: 'investors', skin: '#fff6e5', draw: (c) => { dot(c, -0.3, -0.3, 0.2, '#ffffff'); ring(c, 0.7, '#ecdcbd'); } },
  researcher: { label: 'researchers', skin: '#ffd23f', draw: (c) => { ring(c, 0.78, '#fff3c0'); spokes(c, '#fff3c0'); } },
  'tech-enthusiast': { label: 'tech enthusiasts', skin: '#5a2d17', draw: (c) => { c.strokeStyle = '#2f140a'; c.lineWidth = 0.14; c.beginPath(); c.moveTo(-0.15, -0.95); c.bezierCurveTo(0.45, -0.3, -0.45, 0.3, 0.15, 0.95); c.stroke(); } },
  innovator: { label: 'innovators', skin: '#ff8a2a', draw: (c) => { ring(c, 0.8, '#ffc48f'); spokes(c, '#ffc48f'); } },
};
const ROLES = Object.keys(INGREDIENTS);

const dot = (c, x, y, r, fill) => { c.fillStyle = fill; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };
const ring = (c, r, stroke) => { c.strokeStyle = stroke; c.lineWidth = 0.1; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke(); };
const spokes = (c, stroke) => {
  c.strokeStyle = stroke; c.lineWidth = 0.08; c.beginPath();
  for (let i = 0; i < 8; i += 1) { const a = (i * Math.PI) / 4; c.moveTo(0, 0); c.lineTo(Math.cos(a) * 0.78, Math.sin(a) * 0.78); }
  c.stroke();
};
const star = (c, fill) => {
  c.fillStyle = fill; c.beginPath();
  for (let i = 0; i < 10; i += 1) { const a = (i * Math.PI) / 5; const r = i % 2 ? 0.18 : 0.62; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  c.fill();
};

const paint = (c, ball) => {
  c.save();
  c.translate(ball.x, ball.y);
  c.rotate(ball.angle);
  c.scale(ball.r, ball.r);
  dot(c, 0, 0, 1, INGREDIENTS[ball.role].skin);
  INGREDIENTS[ball.role].draw(c);
  c.restore();
};

export const IngredientIcon = ({ role }) => {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, 64, 64);
    paint(c, { x: 32, y: 32, r: 30, angle: 0, role });
  }, [role]);
  return <canvas ref={ref} width="64" height="64" className="h-8 w-8" aria-hidden="true" />;
};

const Pantry = ({ roles, sorted }) => {
  const canvas = useRef(null);
  const sortedRef = useRef(sorted);
  const wake = useRef(() => {});
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    sortedRef.current = sorted;
    wake.current();
  }, [sorted]);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), { threshold: 0.35 });
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!seen || !roles) return undefined;
    const node = canvas.current;
    const c = node.getContext('2d');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pointer = { x: 0, y: 0, dx: 0, dy: 0, ball: null };
    let width; let height; let frame; let quiet = 0; let wasSorted = false;

    const balls = ROLES.flatMap((role) => Array.from({ length: roles[role] || 0 }, () => ({ role })));
    // Shuffled, so they don't fall in role by role.
    for (let i = balls.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [balls[i], balls[j]] = [balls[j], balls[i]];
    }

    const measure = () => {
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      const previous = width;
      width = node.clientWidth;
      height = node.clientHeight;
      node.width = width * scale;
      node.height = height * scale;
      c.setTransform(scale, 0, 0, scale, 0, 0);
      const r = Math.min(Math.sqrt((width * height * 0.5) / (balls.length * Math.PI)), 44);
      balls.forEach((ball, i) => {
        ball.pileR = r * (0.88 + ((i * 7) % 5) * 0.05);
        ball.r ??= ball.pileR;
        if (previous === undefined) {
          Object.assign(ball, { x: r + Math.random() * (width - 2 * r), y: -r - i * r * 0.55, vx: (Math.random() - 0.5) * 3, vy: 0, angle: Math.random() * 6 });
        } else {
          ball.x *= width / previous;
        }
      });
      // One column per role. Balls in the chart are all one size: the largest at
      // which the tallest column still fits, whatever number go side by side.
      const column = width / ROLES.length;
      const tallest = Math.max(...ROLES.map((role) => roles[role] || 0));
      let across = 1;
      let chartR = 0;
      for (let n = 1; n <= 8; n += 1) {
        const fit = Math.min((column * 0.86) / (2 * n), (height - 12) / (2 * Math.ceil(tallest / n)), 44);
        if (fit > chartR) { chartR = fit; across = n; }
      }
      ROLES.forEach((role, index) => {
        balls.filter((ball) => ball.role === role).forEach((ball, i) => {
          ball.tx = column * (index + 0.5) + ((i % across) - (across - 1) / 2) * 2 * chartR;
          ball.ty = height - chartR - Math.floor(i / across) * 2 * chartR;
          ball.chartR = chartR;
        });
      });
    };

    const step = () => {
      const sorting = sortedRef.current;
      if (wasSorted && !sorting) balls.forEach((ball) => { ball.vx = (Math.random() - 0.5) * 26; ball.vy = -10 - Math.random() * 16; });
      wasSorted = sorting;
      balls.forEach((ball) => {
        ball.fromX = ball.x;
        ball.fromY = ball.y;
        ball.r += ((sorting ? ball.chartR : ball.pileR) - ball.r) * 0.12;
        if (sorting) {
          ball.vx = (ball.vx + (ball.tx - ball.x) * 0.06) * 0.74;
          ball.vy = (ball.vy + (ball.ty - ball.y) * 0.06) * 0.74;
        } else if (ball === pointer.ball) {
          ball.vx = (pointer.x - ball.x) * 0.35;
          ball.vy = (pointer.y - ball.y) * 0.35;
        } else {
          ball.vy += 0.7;
          ball.vx *= 0.99;
        }
        ball.x += ball.vx;
        ball.y += ball.vy;
        ball.angle += ball.vx / ball.r;
      });
      if (!sorting) {
        for (let pass = 0; pass < 4; pass += 1) {
          for (let i = 0; i < balls.length; i += 1) {
            const a = balls[i];
            for (let j = i + 1; j < balls.length; j += 1) {
              const b = balls[j];
              const dx = b.x - a.x; const dy = b.y - a.y; const reach = a.r + b.r;
              const square = dx * dx + dy * dy;
              if (square < reach * reach && square > 0) {
                const distance = Math.sqrt(square); const nx = dx / distance; const ny = dy / distance;
                const push = (reach - distance) / 2;
                a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
                const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
                if (closing < 0) { const hit = closing * 0.58; a.vx += nx * hit; a.vy += ny * hit; b.vx -= nx * hit; b.vy -= ny * hit; }
              }
            }
            if (a.x < a.r) { a.x = a.r; a.vx = Math.abs(a.vx) * 0.5; }
            if (a.x > width - a.r) { a.x = width - a.r; a.vx = -Math.abs(a.vx) * 0.5; }
            if (a.y > height - a.r) { a.y = height - a.r; a.vy = -Math.abs(a.vy) * 0.3; a.vx *= 0.96; }
          }
        }
      }
      // Distance actually covered: a ball at rest still carries a frame of gravity.
      return balls.reduce((sum, ball) => sum + Math.hypot(ball.x - ball.fromX, ball.y - ball.fromY), 0) / balls.length;
    };

    const draw = () => {
      c.clearRect(0, 0, width, height);
      balls.forEach((ball) => paint(c, ball));
    };

    const loop = () => {
      quiet = step() < 0.25 && !pointer.ball ? quiet + 1 : 0;
      draw();
      // Everything has come to rest: stop until someone touches it.
      frame = quiet < 40 ? requestAnimationFrame(loop) : null;
    };

    wake.current = () => {
      quiet = 0;
      if (still) {
        for (let i = 0; i < 500; i += 1) step();
        draw();
      } else if (!frame) {
        frame = requestAnimationFrame(loop);
      }
    };

    const place = (event) => {
      const box = node.getBoundingClientRect();
      pointer.x = event.clientX - box.left;
      pointer.y = event.clientY - box.top;
    };
    const grab = (event) => {
      place(event);
      // The nearest one, with some slack: a fingertip often lands between two.
      const gap = (ball) => Math.hypot(ball.x - pointer.x, ball.y - pointer.y) - ball.r;
      const nearest = balls.reduce((best, ball) => (gap(ball) < gap(best) ? ball : best));
      pointer.ball = gap(nearest) < 14 ? nearest : null;
      if (pointer.ball && !sortedRef.current && !still) { node.setPointerCapture(event.pointerId); wake.current(); }
    };
    const release = () => { pointer.ball = null; };
    const resize = new ResizeObserver(() => { measure(); wake.current(); });

    measure();
    resize.observe(node);
    node.addEventListener('pointerdown', grab);
    node.addEventListener('pointermove', place);
    node.addEventListener('pointerup', release);
    node.addEventListener('pointercancel', release);
    wake.current();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      node.removeEventListener('pointerdown', grab);
      node.removeEventListener('pointermove', place);
      node.removeEventListener('pointerup', release);
      node.removeEventListener('pointercancel', release);
      wake.current = () => {};
    };
  }, [seen, roles]);

  // pan-y: a finger can still scroll the page from here.
  return <canvas ref={canvas} aria-hidden="true" className="block h-[50svh] max-h-[32rem] min-h-[20rem] w-full cursor-grab touch-pan-y active:cursor-grabbing" />;
};

export default Pantry;
