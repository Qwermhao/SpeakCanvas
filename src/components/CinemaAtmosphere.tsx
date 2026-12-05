import React from 'react';

export type CinemaMood = 'neutral' | 'tension' | 'loss' | 'profit' | 'grounding';

interface Props {
  mood: CinemaMood;
}

/**
 * Restrained 35mm cinema film-stock surface:
 * Matte warm charcoal (#0B0B0A), subtle directional tungsten falloff,
 * soft optical edge vignette, and fine analog grain. Zero neon AI blobs or sparkles.
 */
export const CinemaAtmosphere: React.FC<Props> = ({ mood }) => {
  const stockClass =
    mood === 'loss'
      ? 'film-stock-loss'
      : mood === 'profit'
        ? 'film-stock-profit'
        : 'film-stock-bg';

  return (
    <>
      <div
        className={`fixed inset-0 pointer-events-none z-0 transition-all duration-[1800ms] ease-out ${stockClass}`}
        aria-hidden="true"
      />
      <div className="fixed inset-0 pointer-events-none z-0 film-vignette" aria-hidden="true" />
      <div className="fixed inset-0 pointer-events-none z-0 film-grain" aria-hidden="true" />
    </>
  );
};
