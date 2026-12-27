import React, { useEffect, useRef } from 'react';
import { useHris } from '../context/HrisContext';
import { ChristmasTree } from './ChristmasTree';

interface StarParticle {
  x: number;
  y: number;
  radius: number;
  baseAlpha: number;
  twinkleSpeed: number;
  twinklePhase: number;
  vx: number;
  vy: number;
  color: string;
  glow: boolean;
}

interface ShootingStar {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  length: number;
  life: number;
  maxLife: number;
}

interface SnowflakeParticle {
  x: number;
  y: number;
  radius: number;
  vy: number;
  vxDrift: number;
  swayAmp: number;
  swaySpeed: number;
  swayPhase: number;
  alpha: number;
  softGlow: boolean;
}

const STAR_COLORS = [
  '255, 255, 255', // Putih bintang
  '255, 255, 255',
  '186, 230, 253', // Biru es / cyan lembut
  '224, 242, 254', // Perak kebiruan
  '253, 230, 138', // Emas pucat
  '199, 210, 254', // Indigo pucat
];

/**
 * Latar belakang Cosmic Glassmorphism untuk Light Mode maupun Night Mode:
 * Langit berbintang dengan partikel bintang halus bergerak (animated starfield),
 * kedalaman paralaks, kelip halus, dan sesekali bintang jatuh.
 */
export function StarryBackdrop() {
  const { theme, starDensity, christmasTheme } = useHris();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Kepadatan 1–100 dibaca tiap frame lewat ref: menggeser slider hanya mengubah
  // jumlah bintang/salju yang digambar, tanpa membangun ulang atau me-restart animasi.
  const densityRef = useRef(starDensity);
  // Tema juga dibaca tiap frame: di langit siang bintang digambar lebih pudar
  // supaya tidak tampak seperti bintik debu di atas latar terang.
  const themeRef = useRef(theme);
  const christmasRef = useRef(christmasTheme);
  // Gambar ulang manual: saat prefers-reduced-motion tidak ada loop animasi,
  // jadi tanpa ini perubahan kepadatan tidak terlihat sampai halaman dimuat ulang.
  const redrawRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    densityRef.current = starDensity;
    themeRef.current = theme;
    christmasRef.current = christmasTheme;
    redrawRef.current?.();
  }, [starDensity, theme, christmasTheme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let stars: StarParticle[] = [];
    let snowflakes: SnowflakeParticle[] = [];
    const meteor: ShootingStar = {
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      length: 90,
      life: 0,
      maxLife: 0.9,
    };
    let nextMeteorTimer = 2.8;

    const buildStars = () => {
      const area = width * height;
      // Kumpulan dibuat untuk kepadatan maksimum (100 = dua kali jumlah baku);
      // jumlah yang digambar dihitung dari densityRef tiap frame. Kepadatan 1
      // menyisakan 1% (nyaris kosong), 50 = jumlah baku.
      const base = Math.min(340, Math.max(150, Math.round(area / 6200)));
      const count = base * 2;
      stars = new Array<StarParticle>(count);
      for (let i = 0; i < count; i += 1) {
        const layerRoll = Math.random();
        // 3 lapis kedalaman: debu jauh (60%), bintang sedang (30%), bintang terang (10%)
        const depth = layerRoll < 0.6 ? 0 : layerRoll < 0.9 ? 1 : 2;
        const radius =
          depth === 0
            ? 0.55 + Math.random() * 0.65
            : depth === 1
              ? 1.0 + Math.random() * 0.85
              : 1.65 + Math.random() * 1.15;
        const speedBase = depth === 0 ? 4.5 : depth === 1 ? 9.5 : 16;
        stars[i] = {
          x: Math.random() * width,
          y: Math.random() * height,
          radius,
          baseAlpha:
            depth === 0
              ? 0.25 + Math.random() * 0.4
              : depth === 1
                ? 0.48 + Math.random() * 0.42
                : 0.72 + Math.random() * 0.28,
          twinkleSpeed: 0.7 + Math.random() * 1.9,
          twinklePhase: Math.random() * Math.PI * 2,
          vx: (Math.random() - 0.35) * speedBase * 0.42,
          vy: -(speedBase * (0.65 + Math.random() * 0.55)),
          color: STAR_COLORS[i % STAR_COLORS.length],
          glow: depth === 2,
        };
      }

      const snowBase = Math.min(220, Math.max(90, Math.round(area / 9500)));
      const snowCount = snowBase * 2;
      snowflakes = new Array<SnowflakeParticle>(snowCount);
      for (let i = 0; i < snowCount; i += 1) {
        const layerRoll = Math.random();
        // 3 lapis kedalaman salju: kabut jauh (50%), serpih sedang (35%), bokeh depan (15%)
        const depth = layerRoll < 0.5 ? 0 : layerRoll < 0.85 ? 1 : 2;
        snowflakes[i] = {
          x: Math.random() * width,
          y: Math.random() * height,
          radius:
            depth === 0
              ? 0.9 + Math.random() * 0.7
              : depth === 1
                ? 1.7 + Math.random() * 1.1
                : 2.9 + Math.random() * 1.6,
          vy:
            depth === 0
              ? 18 + Math.random() * 14
              : depth === 1
                ? 34 + Math.random() * 20
                : 52 + Math.random() * 26,
          vxDrift: (Math.random() - 0.35) * 10,
          swayAmp: depth === 0 ? 6 : depth === 1 ? 12 : 18,
          swaySpeed: 0.7 + Math.random() * 1.1,
          swayPhase: Math.random() * Math.PI * 2,
          alpha:
            depth === 0
              ? 0.34 + Math.random() * 0.25
              : depth === 1
                ? 0.58 + Math.random() * 0.27
                : 0.75 + Math.random() * 0.22,
          softGlow: depth === 2,
        };
      }
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildStars();
    };

    const drawFrame = (timeSec: number, dt: number) => {
      ctx.clearRect(0, 0, width, height);

      // Langit siang: bintang dan meteor diredupkan agar tidak seperti debu.
      const starFade = themeRef.current === 'dark' ? 1 : 0.55;

      const visible = Math.min(
        stars.length,
        Math.max(1, Math.round((stars.length * densityRef.current) / 100))
      );

      for (let i = 0; i < visible; i += 1) {
        const s = stars[i];
        if (!reducedMotion && dt > 0) {
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          if (s.y < -4) {
            s.y = height + 4;
            s.x = Math.random() * width;
          } else if (s.x < -4) {
            s.x = width + 4;
          } else if (s.x > width + 4) {
            s.x = -4;
          }
        }

        const twinkle = reducedMotion
          ? 0.85
          : 0.62 + 0.38 * Math.sin(timeSec * s.twinkleSpeed + s.twinklePhase);
        const alpha = Math.min(1, s.baseAlpha * twinkle) * starFade;

        if (s.glow) {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.radius * 3.1, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${s.color}, ${(alpha * 0.18).toFixed(3)})`;
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${s.color}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }

      if (christmasRef.current) {
        const isDark = themeRef.current === 'dark';
        const visibleSnow = Math.min(
          snowflakes.length,
          Math.max(1, Math.round((snowflakes.length * densityRef.current) / 100))
        );
        for (let i = 0; i < visibleSnow; i += 1) {
          const f = snowflakes[i];
          if (!reducedMotion && dt > 0) {
            f.y += f.vy * dt;
            f.x += f.vxDrift * dt + Math.sin(timeSec * f.swaySpeed + f.swayPhase) * f.swayAmp * dt;
            if (f.y > height + 8) {
              f.y = -8;
              f.x = Math.random() * width;
            }
            if (f.x < -8) {
              f.x = width + 8;
            } else if (f.x > width + 8) {
              f.x = -8;
            }
          }

          const flakeAlpha = isDark ? f.alpha : Math.min(0.95, f.alpha * 0.92);
          if (f.softGlow) {
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.radius * 2.2, 0, Math.PI * 2);
            ctx.fillStyle = isDark
              ? `rgba(224, 242, 254, ${(flakeAlpha * 0.22).toFixed(3)})`
              : `rgba(147, 197, 253, ${(flakeAlpha * 0.28).toFixed(3)})`;
            ctx.fill();
          }

          ctx.beginPath();
          ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${flakeAlpha.toFixed(3)})`;
          ctx.fill();
          if (!isDark && f.radius >= 1.6) {
            ctx.strokeStyle = `rgba(125, 168, 224, ${(flakeAlpha * 0.45).toFixed(3)})`;
            ctx.lineWidth = 0.7;
            ctx.stroke();
          }
        }
      }

      if (!reducedMotion && dt > 0) {
        if (!meteor.active) {
          nextMeteorTimer -= dt;
          if (nextMeteorTimer <= 0 && width > 320) {
            meteor.active = true;
            meteor.x = width * (0.25 + Math.random() * 0.65);
            meteor.y = height * (0.05 + Math.random() * 0.3);
            meteor.vx = -(360 + Math.random() * 180);
            meteor.vy = 210 + Math.random() * 110;
            meteor.length = 85 + Math.random() * 55;
            meteor.life = 0;
            meteor.maxLife = 0.75 + Math.random() * 0.35;
            nextMeteorTimer = 5.5 + Math.random() * 5.5;
          }
        } else {
          meteor.life += dt;
          meteor.x += meteor.vx * dt;
          meteor.y += meteor.vy * dt;
          const progress = meteor.life / meteor.maxLife;
          if (progress >= 1) {
            meteor.active = false;
          } else {
            const fade = Math.sin(progress * Math.PI) * starFade;
            const norm = Math.hypot(meteor.vx, meteor.vy) || 1;
            const tailX = meteor.x - (meteor.vx / norm) * meteor.length;
            const tailY = meteor.y - (meteor.vy / norm) * meteor.length;
            const grad = ctx.createLinearGradient(meteor.x, meteor.y, tailX, tailY);
            grad.addColorStop(0, `rgba(255, 255, 255, ${(0.88 * fade).toFixed(3)})`);
            grad.addColorStop(0.35, `rgba(186, 230, 253, ${(0.45 * fade).toFixed(3)})`);
            grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(meteor.x, meteor.y);
            ctx.lineTo(tailX, tailY);
            ctx.stroke();
          }
        }
      }
    };

    resize();
    drawFrame(0, 0);
    redrawRef.current = () => drawFrame(0, 0);

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      drawFrame(now / 1000, dt);
      rafId = window.requestAnimationFrame(tick);
    };

    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }

    window.addEventListener('resize', resize);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      redrawRef.current = null;
    };
  }, []);

  return (
    <>
      <div
        aria-hidden="true"
        className={`no-print pointer-events-none fixed inset-0 z-0 overflow-hidden ${
          theme === 'dark' ? 'sbm-starry-sky' : 'sbm-starry-sky-light'
        }${christmasTheme ? ' sbm-christmas-sky' : ''}`}
      >
        <div className="sbm-stars-layer-1 absolute inset-0" />
        <div className="sbm-stars-layer-2 absolute inset-0" />
        <canvas ref={canvasRef} className="absolute inset-0 block w-full h-full" />
      </div>
      {christmasTheme && <ChristmasTree variant="corner" />}
    </>
  );
}
