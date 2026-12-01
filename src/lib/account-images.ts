import { accountData, accountScope, currentAccountId } from './account';
import { supabaseUrl } from '../account-config';

const maxBytes = 5 * 1024 * 1024;
export const accountImageAccept = 'image/jpeg,image/png,image/webp';
export type AccountImage = { name: string; label: string };
const folder = (owner: string) => `${owner}/${accountScope}`;
const bucket = (artwork: boolean) => artwork ? 'clover-artwork' : 'clover-private';
const path = (owner: string, name: string) => `${folder(owner)}/${name}`;
const acceptableName = /^[a-f0-9-]{36}--[a-zA-Z0-9_-]{1,260}\.webp$/;
const pathPart = (value: string) => btoa(String.fromCharCode(...new TextEncoder().encode(Array.from(value.trim()).slice(0, 45).join('') || '사진'))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function imageLabel(name: string) {
  try { return `${new TextDecoder().decode(Uint8Array.from(atob(name.slice(38, -5).replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0)))}.webp`; }
  catch { return '보관한 이미지.webp'; }
}

export async function listAccountImages(owner: string, artwork = false) {
  const storage = (await accountData(owner)).storage.from(bucket(artwork));
  const images: AccountImage[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await storage.list(folder(owner), { limit: 100, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error || currentAccountId() !== owner) throw new Error('이미지 목록을 열지 못했어요.');
    images.push(...(data ?? []).filter(item => item.id && acceptableName.test(item.name)).map(item => ({ name: item.name, label: imageLabel(item.name) })));
    if (!data || data.length < 100) return images;
  }
}

export async function prepareImage(file: File) {
  if (!accountImageAccept.split(',').includes(file.type) || !file.size || file.size > maxBytes) throw new Error('5MB 이하의 JPG, PNG, WebP 이미지를 골라 주세요.');
  const image = await createImageBitmap(file).catch(() => { throw new Error('이 그림을 열 수 없어요. 다른 이미지를 골라 주세요.'); });
  let contents: Blob | null;
  try {
    if (!image.width || !image.height || image.width * image.height > 40_000_000) throw new Error('크기가 더 작은 이미지를 골라 주세요.');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1920 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('이미지를 준비하지 못했어요.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    contents = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', .9));
  } finally { image.close(); }
  if (!contents || contents.type !== 'image/webp' || contents.size > maxBytes) throw new Error('이 브라우저에서 이미지를 준비하지 못했어요. 다른 이미지를 골라 주세요.');
  return contents;
}

export async function addAccountImage(owner: string, file: File) {
  const name = `${crypto.randomUUID()}--${pathPart(file.name.replace(/\.[^.]*$/, ''))}.webp`;
  const contents = await prepareImage(file);
  const { error } = await (await accountData(owner)).storage.from(bucket(false)).upload(path(owner, name), contents, { contentType: contents.type, cacheControl: '0', upsert: false });
  if (error) throw new Error('이미지를 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  return { name, label: imageLabel(name) };
}

export async function readPrivateImage(owner: string, name: string) {
  if (!acceptableName.test(name)) throw new Error('이미지 이름이 올바르지 않아요.');
  const { data, error } = await (await accountData(owner)).storage.from(bucket(false)).download(path(owner, name), {}, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  if (error || !data || currentAccountId() !== owner) throw new Error('이미지를 열지 못했어요.');
  return data;
}

export async function publishAccountImage(owner: string, name: string) {
  const contents = await readPrivateImage(owner, name);
  const storage = (await accountData(owner)).storage.from(bucket(true));
  const { error } = await storage.upload(path(owner, name), contents, { contentType: contents.type, cacheControl: '0', upsert: false });
  if (error) throw new Error('공개용 그림을 만들지 못했어요. 제작자 권한을 확인한 뒤 다시 시도해 주세요.');
}

export async function deleteAccountImage(owner: string, name: string) {
  if (!acceptableName.test(name)) throw new Error('이미지 이름이 올바르지 않아요.');
  const { error } = await (await accountData(owner)).storage.from(bucket(false)).remove([path(owner, name)]);
  if (error) throw new Error('이미지를 삭제하지 못했어요.');
}

export async function deleteLegacyArtwork(owner: string, name: string) {
  if (!acceptableName.test(name)) throw new Error('이미지 이름을 확인해 주세요.');
  const { data, error } = await (await accountData(owner)).storage.from(bucket(true)).remove([path(owner, name)]);
  if (error || !data?.length) throw new Error('기존 공개 파일을 삭제하지 못했어요. 잠시 뒤 다시 시도하거나 관리자에게 알려 주세요.');
}

export function publicImageAddress(owner: string, name: string) {
  return `${supabaseUrl}/storage/v1/object/public/clover-artwork/${owner}/${accountScope}/${encodeURIComponent(name)}`;
}
