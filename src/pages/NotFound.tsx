import { Link } from 'react-router';

export default function NotFound() {
  return <main className="story-shell" style={{ display: 'grid', placeItems: 'center', minHeight: '70vh', padding: '2rem', textAlign: 'center' }}>
    <section>
      <h1>페이지를 찾을 수 없어요</h1>
      <p>주소가 바뀌었거나 없는 페이지예요. 홈에서 다시 찾아 주세요.</p>
      <Link className="studio-button" to="/" style={{ display: 'inline-block', marginTop: '1rem' }}>홈으로 가기</Link>
    </section>
  </main>;
}
