import { memo, useState } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import './post-body.css';
import { bundledImage } from '../clover-images';
import { isArtworkAddress } from '../artwork';

// Keep legacy bodies literal without changing the saved post structure.
export const markdownMarker = '<!-- clover:markdown -->\n';

export function postUrl(value: string, kind: 'link' | 'image') {
  const input = value.trim();
  if (isArtworkAddress(input)) return input;
  if (kind === 'image') {
    const local = bundledImage(input);
    if (local) return local;
  }
  if (!(kind === 'image' ? /^https:\/\//i : /^https?:\/\//i).test(input) || /[\s\\]/u.test(input)) return '';
  try {
    const url = new URL(input);
    return url.hostname && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function PostImage({ src, alt = '' }: { src?: string; alt?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span className="post-image-fallback">이미지를 열 수 없어요{alt ? `: ${alt}` : '.'}</span>;
  return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

const components: Components = {
  a: ({ href, children }) => href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}<span className="sr-only"> (새 탭)</span></a> : <span>{children}</span>,
  img: ({ src, alt }) => <PostImage key={src} src={src} alt={alt} />,
  h1: ({ children }) => <h2>{children}</h2>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h4>{children}</h4>,
  h4: ({ children }) => <h5>{children}</h5>,
  h5: ({ children }) => <h6>{children}</h6>,
};

export const PostBody = memo(function PostBody({ body }: { body: string }) {
  if (!body.startsWith(markdownMarker)) return <div className="post-prose post-plain">{body}</div>;
  return <div className="post-prose" translate="yes"><Markdown skipHtml remarkPlugins={[remarkBreaks]} components={components}
    urlTransform={(url, key) => postUrl(url, key === 'src' ? 'image' : 'link')}>{body.slice(markdownMarker.length)}</Markdown></div>;
});
