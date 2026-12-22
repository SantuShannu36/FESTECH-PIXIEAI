import { PrismLightCanvas } from './PrismLightCanvas';

interface PrismRefractSceneProps {
  variant?: 'intro' | 'hero';
}

/**
 * Clean, cinematic Apple-keynote prism refraction scene over /snapshift-prism.jpg.
 * Uses a single smooth feathered left-to-right optical mask (zero harsh polygon seams
 * and zero washed-out white flashes) paired with whisper-subtle micro-glint particles.
 */
export function PrismRefractScene({ variant = 'hero' }: PrismRefractSceneProps) {
  const isIntro = variant === 'intro';
  const imgUrl = '/snapshift-prism.jpg';

  return (
    <div
      className={`relative w-full overflow-hidden ${
        isIntro
          ? 'pixie-prism-intro-frame pixie-prism-dolly mx-auto w-[min(96vw,860px)] aspect-[16/9]'
          : 'aspect-[16/9] w-full bg-[#050710]'
      }`}
    >
      {/* Resting low-exposure glass silhouette (intro only — gently dims before light flows across) */}
      {isIntro && (
        <img
          src={imgUrl}
          alt=""
          aria-hidden="true"
          className="pixie-prism-silhouette pointer-events-none absolute inset-0 h-full w-full object-cover select-none"
          draggable={false}
        />
      )}

      {/* Razor-sharp full-resolution photorealistic prism revealed by a silky feathered light wave */}
      <img
        src={imgUrl}
        alt="3D crystal prism refracting stacked documents into Excel, Word, PowerPoint, PDF, and JSON glass icons"
        className={`relative z-10 h-full w-full object-cover select-none ${
          isIntro ? 'pixie-prism-soft-reveal' : 'pixie-prism-hero-clear'
        }`}
        draggable={false}
      />

      {/* Whisper-soft optical glint particles & floating dust motes (no blinding flashes) */}
      <div className="pointer-events-none absolute inset-0 z-20">
        <PrismLightCanvas variant={variant} />
      </div>
    </div>
  );
}
