import { useEffect, useRef } from 'react';

interface PrismLightCanvasProps {
  variant: 'intro' | 'hero';
}

interface DustMote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
}

interface RayTarget {
  x: number;
  y: number;
  rgb: [number, number, number];
  offset: number;
}

// Subtle glint tracks aligned to the exact ray-traced beams in /snapshift-prism.jpg
const PRISM_IN = { x: 0.425, y: 0.49 };
const PRISM_OUT = { x: 0.515, y: 0.49 };

const RAYS: RayTarget[] = [
  { x: 0.695, y: 0.185, rgb: [110, 231, 183], offset: 0.0 },  // Excel (X)
  { x: 0.785, y: 0.345, rgb: [147, 197, 253], offset: 0.2 },  // Word (W)
  { x: 0.825, y: 0.518, rgb: [253, 186, 116], offset: 0.4 },  // PowerPoint (P)
  { x: 0.785, y: 0.695, rgb: [253, 164, 175], offset: 0.6 },  // PDF
  { x: 0.695, y: 0.832, rgb: [216, 180, 254], offset: 0.8 },  // JSON ({ })
];

function drawSoftPearl(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rgb: [number, number, number],
  alpha: number,
) {
  if (alpha <= 0.004) return;
  const [r, g, b] = rgb;
  const gRad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  gRad.addColorStop(0, `rgba(255,255,255,${alpha})`);
  gRad.addColorStop(0.35, `rgba(${r},${g},${b},${alpha * 0.55})`);
  gRad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = gRad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Refined, ultra-subtle ambient light layer over /snapshift-prism.jpg.
 * Intentionally avoids harsh white flashes or thick fake laser strokes so the
 * photorealistic glass, dispersion, and embossed format icons stay razor-sharp.
 */
export function PrismLightCanvas({ variant }: PrismLightCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const motes: DustMote[] = Array.from({ length: 42 }, () => ({
      x: 0.08 + Math.random() * 0.84,
      y: 0.08 + Math.random() * 0.84,
      r: 0.45 + Math.random() * 0.9,
      vx: (Math.random() - 0.5) * 0.005,
      vy: -0.003 - Math.random() * 0.005,
      phase: Math.random() * Math.PI * 2,
    }));

    const isIntro = variant === 'intro';
    const startTs = performance.now();
    let rafId = 0;

    const render = (now: number) => {
      const t = (now - startTs) / 1000;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';

      // Fast intro gating synced to the snappy ~1.25s prism beat
      const liveGate = isIntro ? Math.max(0, Math.min(1, (t - 0.14) / 0.34)) : 1;
      const speed = isIntro ? 0.9 : 0.44;

      if (liveGate > 0.02) {
        // 1. Subtle single light pearl gliding along the incoming cyan ray
        const inFrac = (t * (isIntro ? 0.95 : 0.42)) % 1;
        const inFade = Math.sin(inFrac * Math.PI) * 0.30 * liveGate;
        drawSoftPearl(
          ctx,
          inFrac * PRISM_IN.x * w,
          PRISM_IN.y * h,
          Math.max(10, h * 0.032),
          [186, 230, 253],
          inFade,
        );

        // 2. Whisper-soft breathing prism shimmer (never washes out glass facets)
        const coreBreath = (0.10 + 0.05 * Math.sin(t * 2.1)) * liveGate;
        drawSoftPearl(
          ctx,
          PRISM_IN.x * w + w * 0.015,
          PRISM_IN.y * h,
          Math.max(20, h * 0.075),
          [165, 243, 252],
          coreBreath,
        );

        // 3. Delicate traveling energy pearls gliding outward along each ray
        const outGate = isIntro ? Math.max(0, Math.min(1, (t - 0.40) / 0.32)) : 1;
        if (outGate > 0.02) {
          RAYS.forEach((ray) => {
            const frac = (t * speed + ray.offset) % 1;
            const px = (PRISM_OUT.x + (ray.x - PRISM_OUT.x) * frac) * w;
            const py = (PRISM_OUT.y + (ray.y - PRISM_OUT.y) * frac) * h;
            const alpha = Math.sin(frac * Math.PI) * 0.28 * outGate;
            drawSoftPearl(ctx, px, py, Math.max(8, h * 0.026), ray.rgb, alpha);
          });
        }
      }

      // 4. Tiny calm floating dust specks in the dark chamber
      for (const m of motes) {
        m.x += m.vx * 0.016;
        m.y += m.vy * 0.016;
        if (m.y < 0.04) {
          m.y = 0.96;
          m.x = 0.08 + Math.random() * 0.84;
        }
        if (m.x < 0.04) m.x = 0.96;
        if (m.x > 0.96) m.x = 0.04;

        const twinkle = 0.55 + 0.45 * Math.sin(t * 2.2 + m.phase);
        const alpha = (0.14 + liveGate * 0.14) * twinkle;
        ctx.fillStyle = `rgba(215, 232, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      ro?.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [variant]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="h-full w-full"
      style={{ mixBlendMode: 'screen' }}
    />
  );
}
