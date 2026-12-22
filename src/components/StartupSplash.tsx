import { useEffect, useState } from 'react';
import { PixieLogo } from './PixieLogo';
import { PrismRefractScene } from './PrismRefractScene';

interface StartupSplashProps {
  onComplete?: () => void;
}

type SplashPhase = 'studio' | 'app' | 'flow' | 'exit' | 'done';

/**
 * Minimalist abstract three-beat cinema intro over pure matte black (#050710):
 * 1. Team Pixel Forge
 * 2. Snap Shift prism mark
 * 3. Abstract flowing triad: Drop — Refine — Export
 */
export function StartupSplash({ onComplete }: StartupSplashProps) {
  const [phase, setPhase] = useState<SplashPhase>(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return 'done';
    }
    return 'studio';
  });

  useEffect(() => {
    if (phase === 'done') {
      onComplete?.();
      return;
    }

    if (phase === 'exit') {
      const doneTimer = window.setTimeout(() => {
        setPhase('done');
        onComplete?.();
      }, 300);
      return () => window.clearTimeout(doneTimer);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPhase('exit');
    };
    window.addEventListener('keydown', onKeyDown);

    const timer =
      phase === 'studio'
        ? window.setTimeout(() => setPhase('app'), 650)
        : phase === 'app'
          ? window.setTimeout(() => setPhase('flow'), 650)
          : window.setTimeout(() => setPhase('exit'), 1250);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [phase, onComplete]);

  if (phase === 'done') return null;

  const dismiss = () => {
    if (phase !== 'exit') setPhase('exit');
  };

  return (
    <div
      role="dialog"
      aria-label="Snap Shift intro"
      onClick={dismiss}
      className={`pixie-splash-overlay fixed inset-0 z-[100] flex items-center justify-center p-6 cursor-pointer overflow-hidden ${
        phase === 'exit' ? 'pixie-splash-exit' : ''
      }`}
    >
      {/* Abstract ambient breathing orb — zero clutter, pure cinema void */}
      <div className="pixie-abstract-orb pointer-events-none" aria-hidden="true" />
      <div className="pixie-abstract-ring pixie-abstract-ring-1 pointer-events-none" aria-hidden="true" />
      <div className="pixie-abstract-ring pixie-abstract-ring-2 pointer-events-none" aria-hidden="true" />

      {/* Center Minimal Stage */}
      <div className="relative z-10 flex flex-col items-center justify-center text-center select-none">
        {phase === 'studio' && (
          <div key="beat-studio" className="pixie-abstract-beat flex flex-col items-center">
            <span
              className="mb-3 h-[1px] w-10"
              style={{ background: 'linear-gradient(90deg, transparent, var(--ui-intro-line-1), transparent)' }}
            />
            <span
              className="font-mono text-[11px] font-medium uppercase tracking-[0.42em]"
              style={{ color: 'var(--ui-intro-muted)' }}
            >
              Powered by
            </span>
            <h1
              className="mt-2 font-display text-xl sm:text-4xl font-semibold tracking-[0.12em] sm:tracking-[0.14em] uppercase"
              style={{ color: 'var(--ui-intro-text)' }}
            >
              <span className="pixie-gradient-text font-bold">Team</span> Pixel Forge
            </h1>
            <span
              className="mt-4 h-[1px] w-16"
              style={{ background: 'linear-gradient(90deg, transparent, var(--ui-intro-line-2), transparent)' }}
            />
          </div>
        )}

        {phase === 'app' && (
          <div key="beat-app" className="pixie-abstract-beat flex flex-col items-center">
            <div className="relative mb-6 flex items-center justify-center">
              <div className="pixie-abstract-prism-glow absolute h-28 w-28 rounded-full" />
              <PixieLogo size={68} />
            </div>
            <h2
              className="font-display text-4xl sm:text-6xl font-bold tracking-tight"
              style={{ color: 'var(--ui-intro-text)' }}
            >
              Snap <span className="pixie-gradient-text">Shift</span>
            </h2>
          </div>
        )}

        {(phase === 'flow' || phase === 'exit') && (
          <div key="beat-flow" className="pixie-abstract-beat flex w-[min(96vw,780px)] flex-col items-center">
            <PrismRefractScene variant="intro" />
            <div
              className="mt-3 flex items-center gap-3 font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.26em]"
              style={{ color: 'var(--ui-intro-dot)' }}
            >
              <span style={{ color: 'var(--ui-intro-fmt-xlsx)' }}>XLSX</span>
              <span>·</span>
              <span style={{ color: 'var(--ui-intro-fmt-docx)' }}>DOCX</span>
              <span>·</span>
              <span style={{ color: 'var(--ui-intro-fmt-pptx)' }}>PPTX</span>
              <span>·</span>
              <span style={{ color: 'var(--ui-intro-fmt-pdf)' }}>PDF</span>
              <span>·</span>
              <span style={{ color: 'var(--ui-intro-fmt-json)' }}>JSON</span>
            </div>
          </div>
        )}
      </div>

      {/* Whisper-subtle skip indicator */}
      <span
        className="pointer-events-none fixed bottom-6 left-1/2 -translate-x-1/2 font-mono text-[10px] tracking-[0.3em] uppercase"
        style={{ color: 'var(--ui-intro-hint)' }}
      >
        esc
      </span>
    </div>
  );
}
