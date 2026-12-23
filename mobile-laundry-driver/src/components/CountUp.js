import { useEffect, useRef, useState } from 'react';

const DURATION_MS = 800;

/** The web's components/CountUp.jsx: a number that counts up to its value (ease-out cubic, 0.8 s). */
export default function CountUp({ value, format = String }) {
  const [shown, setShown] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    const from = latest.current;
    const start = Date.now();
    let frame;
    const tick = () => {
      const t = Math.min(Math.max((Date.now() - start) / DURATION_MS, 0), 1);
      const eased = 1 - (1 - t) ** 3;
      latest.current = t < 1 ? Math.round(from + (value - from) * eased) : value;
      setShown(latest.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return format(shown);
}
