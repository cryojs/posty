import { useEffect, useRef } from 'react';

export const asset = (src: string) => `${import.meta.env.BASE_URL}${src}`;

/** A strip of the green painter's tape that holds the real Posty together. */
export function Tape({ className = '' }: { className?: string }) {
  return <span className={`how-tape ${className}`} aria-hidden />;
}

/** A short muted clip that loops only while it's on screen. */
export function LoopVideo({ src, poster, label, className = '' }: { src: string; poster?: string; label: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) v.play().catch(() => {});
        else v.pause();
      },
      { threshold: 0.4 },
    );
    io.observe(v);
    return () => io.disconnect();
  }, []);
  return (
    <video
      ref={ref}
      src={asset(src)}
      poster={poster ? asset(poster) : undefined}
      aria-label={label}
      muted
      loop
      playsInline
      preload="none"
      className={className}
    />
  );
}

/** An empty frame waiting for a photo. */
export function PhotoSlot({ className = '', label = 'photo coming soon' }: { className?: string; label?: string }) {
  return (
    <div className={`how-slot ${className}`}>
      <svg viewBox="0 0 32 32" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
        <path d="M4 10 Q4 8 6 8 H10 L12 5 H20 L22 8 H26 Q28 8 28 10 V25 Q28 27 26 27 H6 Q4 27 4 25 Z" />
        <circle cx="16" cy="17" r="5" />
      </svg>
      <span>{label}</span>
    </div>
  );
}

/** Image, looping clip or empty slot, whichever the entry has. */
export function Media({ src, poster, alt, className = '' }: { src?: string; poster?: string; alt: string; className?: string }) {
  if (!src) return <PhotoSlot className={className} />;
  if (src.endsWith('.mp4')) return <LoopVideo src={src} poster={poster} label={alt} className={`object-cover ${className}`} />;
  return <img src={asset(src)} alt={alt} loading="lazy" className={`object-cover ${className}`} />;
}
