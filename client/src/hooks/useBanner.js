import { useCallback, useRef, useState } from 'react';

export function useBanner() {
  const [banner, setBanner] = useState(null);
  const timerRef = useRef(null);

  const flash = useCallback((message, { error = false, ms = 3600 } = {}) => {
    setBanner({ message, error });
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setBanner(null), ms);
  }, []);

  return { banner, flash };
}
