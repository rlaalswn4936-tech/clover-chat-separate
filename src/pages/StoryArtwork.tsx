import { useState } from 'react';

export function StoryArtwork({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p className="story-artwork-unavailable" role="status">이미지를 불러오지 못했어요.</p>;
  return <img src={src} width="832" height="1216" fetchPriority="high" alt={alt} referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}
