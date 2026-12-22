import { useEffect, useRef } from 'react';
import type { WebsiteThemeId } from './AppearanceMenu';

interface AuroraCanvasProps {
  theme: WebsiteThemeId;
}

interface Mote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  phase: number;
  colorIdx: number;
}

const THEME_PALETTES: Record<WebsiteThemeId, string[]> = {
  midnight: ['rgba(129,140,248,', 'rgba(34,211,238,', 'rgba(232,121,249,', 'rgba(255,255,255,'],
  ocean: ['rgba(56,189,248,', 'rgba(45,212,191,', 'rgba(129,140,248,', 'rgba(224,242,254,'],
  daylight: ['rgba(79,70,229,', 'rgba(14,165,233,', 'rgba(217,70,239,', 'rgba(255,255,255,'],
  emerald: ['rgba(16,185,129,', 'rgba(45,212,191,', 'rgba(132,204,22,', 'rgba(236,253,245,'],
  sunset: ['rgba(251,146,60,', 'rgba(192,132,252,', 'rgba(244,114,182,', 'rgba(255,251,235,'],
};

const SPOTLIGHT_COLOR: Record<WebsiteThemeId, string> = {
  midnight: 'rgba(129, 140, 248, 0.20)',
  ocean: 'rgba(56, 189, 248, 0.20)',
  daylight: 'rgba(99, 102, 241, 0.14)',
  emerald: 'rgba(16, 185, 129, 0.14)',
  sunset: 'rgba(251, 146, 60, 0.15)',
};

/**
 * Interactive ambient canvas layer: drifting luminous glass bokeh motes
 * plus a smooth cursor-tracking optical spotlight behind all Liquid Glass cards.
 */
export function AuroraCanvas({ theme }: AuroraCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const palette = THEME_PALETTES[theme] || THEME_PALETTES.midnight;
    const spotlightHex = SPOTLIGHT_COLOR[theme] || SPOTLIGHT_COLOR.midnight;

    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const moteCount = Math.min(44, Math.max(20, Math.floor((width * height) / 36000)));
    const motes: Mote[] = Array.from({ length: moteCount }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1.2 + Math.random() * 2.8,
      vx: (Math.random() - 0.5) * 0.24,
      vy: -0.10 - Math.random() * 0.22,
      alpha: 0.25 + Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2,
      colorIdx: i % palette.length,
    }));

    let targetX = width * 0.5;
    let targetY = height * 0.28;
    let spotX = targetX;
    let spotY = targetY;

    const onMove = (e: MouseEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMove, { passive: true });

    let rafId = 0;
    let tick = 0;

    const render = () => {
      tick += 0.016;
      ctx.clearRect(0, 0, width, height);

      // Smooth cursor spotlight inertia
      spotX += (targetX - spotX) * 0.08;
      spotY += (targetY - spotY) * 0.08;

      const grad = ctx.createRadialGradient(spotX, spotY, 0, spotX, spotY, 420);
      grad.addColorStop(0, spotlightHex);
      grad.addColorStop(0.45, 'rgba(34, 211, 238, 0.07)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Soft floating prism bokeh motes
      for (const m of motes) {
        if (!prefersReduced) {
          m.x += m.vx + Math.sin(tick * 0.7 + m.phase) * 0.12;
          m.y += m.vy;
          if (m.y < -12) {
            m.y = height + 12;
            m.x = Math.random() * width;
          }
          if (m.x < -12) m.x = width + 12;
          if (m.x > width + 12) m.x = -12;
        }
        const twinkle = 0.65 + 0.35 * Math.sin(tick * 1.4 + m.phase);
        const a = (m.alpha * twinkle).toFixed(3);
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fillStyle = `${palette[m.colorIdx]}${a})`;
        ctx.shadowBlur = m.r * 5;
        ctx.shadowColor = `${palette[m.colorIdx]}0.55)`;
        ctx.fill();
      }
      ctx.shadowBlur = 0;

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    render();

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-[1] pointer-events-none"
    />
  );
}
