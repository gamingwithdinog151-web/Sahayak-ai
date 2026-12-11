import React, { useEffect, useState } from 'react';
import { fetchBlobUrl } from '../lib/api.js';

export default function AuthImage({ src, alt, className = '' }) {
  const [blobUrl, setBlobUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    let created = '';
    setFailed(false);
    fetchBlobUrl(src)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        created = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [src]);

  if (failed) {
    return (
      <div className={`flex items-center justify-center bg-[#18181e] text-xs text-[#99959f] ${className}`}>
        Image unavailable
      </div>
    );
  }
  if (!blobUrl) {
    return <div className={`animate-pulse bg-[#18181e] ${className}`} />;
  }
  return <img src={blobUrl} alt={alt} className={className} />;
}
