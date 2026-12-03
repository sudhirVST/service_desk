import { useEffect, useState } from 'react';
import { getAccessToken } from '../api/client.js';

// Photo endpoints are Bearer-auth'd (not cookie-auth'd), so a plain <img
// src="..."> can't attach the token — fetch as a blob and point the <img>
// at a temporary object URL instead.
export function AuthedImage({ path, alt, style, className }) {
  const [url, setUrl] = useState(null);

  useEffect(() => {
    let objectUrl;
    let cancelled = false;
    fetch(`/api/rct${path}`, {
      headers: { Authorization: `Bearer ${getAccessToken()}` },
      credentials: 'include',
    })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error('load failed'))))
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  if (!url) return <div className={`rct-photo-placeholder ${className || ''}`} style={style} />;
  return <img src={url} alt={alt} style={style} className={className} />;
}
