"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

type Dot = { x: number; y: number; vx: number; vy: number; r: number; violet: boolean };
type Ripple = { x: number; y: number; born: number };


// A quiet field of drifting points behind every page. It follows the pointer: a soft glow trails the cursor,
// nearby points are pushed aside and joined to it by thin lines, and a click sends out a ring. Inside the app
// it is dimmed so it never competes with the work. It also publishes the pointer position as --mx/--my (-1 to 1)
// for parallax, and the position inside hovered cards as --px/--py for their spotlight.
export default function CursorField() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pathname = usePathname();
  const calm = useRef(false);

  useEffect(() => {
    calm.current = pathname.startsWith("/app");
  }, [pathname]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const root = document.documentElement;
    // the colors follow the theme: bronze and violet on a light page, gold and violet on a dark one
    const pal = { gold: "216,180,106", violet: "169,107,201", k: 1 };
    const readPalette = () => {
      const cs = getComputedStyle(root);
      pal.gold = cs.getPropertyValue("--field-gold").trim() || pal.gold;
      pal.violet = cs.getPropertyValue("--field-violet").trim() || pal.violet;
      pal.k = root.dataset.theme === "light" ? 0.8 : 1; // faint marks need a little less strength on a pale page
    };
    readPalette();
    const themeWatch = new MutationObserver(readPalette);
    themeWatch.observe(root, { attributes: true, attributeFilter: ["data-theme"] });

    let w = 0;
    let h = 0;
    let dpr = 1;
    let dots: Dot[] = [];
    const ripples: Ripple[] = [];
    const mouse = { tx: -9999, ty: -9999, x: -9999, y: -9999, active: false };
    let raf = 0;
    let last = performance.now();
    // phones and tablets draw half as many frames: the field is decoration, not worth the battery
    const touch = window.matchMedia("(pointer: coarse)").matches;
    let skip = false;

    const build = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5); // sharper than this is invisible for faint lines and costs battery
      w = window.innerWidth;
      h = window.innerHeight;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(24, Math.min(touch ? 48 : 96, Math.round((w * h) / (touch ? 22000 : 15000))));
      dots = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.28,
        vy: (Math.random() - 0.5) * 0.28,
        r: 0.7 + Math.random() * 1.5,
        violet: Math.random() < 0.38,
      }));
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      if (touch) {
        skip = !skip;
        if (skip) return;
      }
      const dt = Math.min(2.5, (now - last) / 16.67);
      last = now;
      const soft = calm.current;
      const linkDist = soft ? 105 : 125;
      const reach = soft ? 150 : 190;
      const dotAlpha = (soft ? 0.32 : 0.55) * pal.k;
      const lineAlpha = (soft ? 0.1 : 0.2) * pal.k;

      // the glow eases toward the pointer, so it feels like it has weight
      const ease = 1 - Math.pow(0.001, dt / 60);
      if (mouse.x < -9000) {
        mouse.x = mouse.tx;
        mouse.y = mouse.ty;
      } else {
        mouse.x += (mouse.tx - mouse.x) * ease;
        mouse.y += (mouse.ty - mouse.y) * ease;
      }

      ctx.clearRect(0, 0, w, h);

      if (mouse.active) {
        const gr = soft ? 230 : 320;
        const g = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, gr);
        g.addColorStop(0, `rgba(${pal.gold},${soft ? 0.07 : 0.13})`);
        g.addColorStop(0.45, `rgba(${pal.violet},${soft ? 0.04 : 0.07})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(mouse.x - gr, mouse.y - gr, gr * 2, gr * 2);
      }

      for (const d of dots) {
        if (mouse.active) {
          const dx = d.x - mouse.x;
          const dy = d.y - mouse.y;
          const dist = Math.hypot(dx, dy);
          if (dist < reach && dist > 0.1) {
            const push = (1 - dist / reach) * 0.55 * dt;
            d.vx += (dx / dist) * push;
            d.vy += (dy / dist) * push;
          }
        }
        d.vx *= 0.985;
        d.vy *= 0.985;
        // never let a point come fully to rest
        if (Math.abs(d.vx) + Math.abs(d.vy) < 0.06) {
          d.vx += (Math.random() - 0.5) * 0.03;
          d.vy += (Math.random() - 0.5) * 0.03;
        }
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (d.x < -10) d.x = w + 10;
        else if (d.x > w + 10) d.x = -10;
        if (d.y < -10) d.y = h + 10;
        else if (d.y > h + 10) d.y = -10;
      }

      ctx.lineWidth = 1;
      for (let i = 0; i < dots.length; i++) {
        const a = dots[i];
        for (let j = i + 1; j < dots.length; j++) {
          const b = dots[j];
          const dx = a.x - b.x;
          if (dx > linkDist || dx < -linkDist) continue;
          const dist = Math.hypot(dx, a.y - b.y);
          if (dist < linkDist) {
            ctx.strokeStyle = `rgba(${a.violet && b.violet ? pal.violet : pal.gold},${(1 - dist / linkDist) * lineAlpha})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
        if (mouse.active) {
          const dist = Math.hypot(a.x - mouse.x, a.y - mouse.y);
          if (dist < reach) {
            ctx.strokeStyle = `rgba(${pal.gold},${(1 - dist / reach) * (soft ? 0.22 : 0.42)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(mouse.x, mouse.y);
            ctx.stroke();
          }
        }
      }

      for (const d of dots) {
        let near = 0;
        if (mouse.active) {
          const dist = Math.hypot(d.x - mouse.x, d.y - mouse.y);
          if (dist < reach) near = 1 - dist / reach;
        }
        ctx.fillStyle = `rgba(${d.violet ? pal.violet : pal.gold},${Math.min(1, dotAlpha + near * 0.45)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r + near * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let i = ripples.length - 1; i >= 0; i--) {
        const age = (now - ripples[i].born) / 900;
        if (age >= 1) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = `rgba(${pal.gold},${(1 - age) * 0.5})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(ripples[i].x, ripples[i].y, 8 + age * 130, 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    // spotlight inside whichever card the pointer is over (set as CSS variables, painted by globals.css)
    let spotRaf = 0;
    let spotEvent: PointerEvent | null = null;
    const spot = () => {
      spotRaf = 0;
      const e = spotEvent;
      if (!e || !(e.target instanceof Element)) return;
      const host = e.target.closest<HTMLElement>(".card, .tile, .mod, .course, .case, .note, .method");
      if (!host) return;
      const r = host.getBoundingClientRect();
      host.style.setProperty("--px", `${e.clientX - r.left}px`);
      host.style.setProperty("--py", `${e.clientY - r.top}px`);
    };

    const onMove = (e: PointerEvent) => {
      mouse.tx = e.clientX;
      mouse.ty = e.clientY;
      mouse.active = true;
      root.style.setProperty("--mx", String((e.clientX / w) * 2 - 1));
      root.style.setProperty("--my", String((e.clientY / h) * 2 - 1));
      spotEvent = e;
      if (!spotRaf) spotRaf = requestAnimationFrame(spot);
    };
    const onLeave = () => {
      mouse.active = false;
    };
    const onDown = (e: PointerEvent) => {
      if (calm.current) return;
      ripples.push({ x: e.clientX, y: e.clientY, born: performance.now() });
    };
    const onResize = () => build();

    if (reduce) {
      themeWatch.disconnect();
      return;
    } // no motion at all for people who asked for less

    build();
    raf = requestAnimationFrame(frame);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onLeave);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      themeWatch.disconnect();
      if (spotRaf) cancelAnimationFrame(spotRaf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return <canvas ref={canvas} className="fx-canvas" aria-hidden="true" />;
}
