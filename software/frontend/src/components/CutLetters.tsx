/** Airmail red and blue, letter by letter, like the control room. */
const CARD = ['#d64534', '#2f5aa8'];
const TILT = [-5, 3, -2, 4, -3, 2, -4];
const LIFT = [0.02, -0.03, 0.01, -0.02, 0.03, -0.01, 0];

/** Letters cut from coloured card, each set down by hand (a hair crooked, a hair high or low). Lines break only between words. */
export function CutLetters({ text, colors = CARD }: { text: string; colors?: string[] }) {
  let n = 0;
  const words = text.split(' ');
  return (
    <span className="paper-title" aria-label={text}>
      {words.map((word, w) => (
        <span key={w} className="cut-gap">
          {w > 0 && ' '}
          <span className="cut-word" aria-hidden>
            {[...word].map((ch, i) => {
              const k = n++;
              return (
                <span key={i} style={{ color: colors[k % colors.length], rotate: `${TILT[k % 7]}deg`, translate: `0 ${LIFT[k % 7]}em` }}>
                  {ch}
                </span>
              );
            })}
          </span>
        </span>
      ))}
    </span>
  );
}
