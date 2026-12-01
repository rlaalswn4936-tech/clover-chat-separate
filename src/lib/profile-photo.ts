export const photoAccept = 'image/jpeg,image/png,image/webp,image/gif,image/avif';

export async function profilePhoto(file: File) {
  if (file.size > 10 * 1024 * 1024 || !photoAccept.split(',').includes(file.type)) throw new Error('10MB 이하의 JPG, PNG, WebP, GIF 또는 AVIF 사진을 골라 주세요.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || width * height > 40_000_000) throw new Error('사진을 열 수 없어요. 크기가 더 작은 사진을 골라 주세요.');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 240;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('이 브라우저에서 사진을 준비하지 못했어요.');
    const side = Math.min(width, height);
    ctx.fillStyle = '#fff8f3';
    ctx.fillRect(0, 0, 240, 240);
    ctx.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, 240, 240);
    const photo = canvas.toDataURL('image/jpeg', .78);
    if (!photo.startsWith('data:image/jpeg;base64,') || photo.length > 96_000) throw new Error('사진을 준비하지 못했어요. 다른 사진을 골라 주세요.');
    return photo;
  } finally { URL.revokeObjectURL(url); }
}
