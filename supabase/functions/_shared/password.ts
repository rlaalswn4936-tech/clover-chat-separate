export const passwordMinimum = 10;

export function validNewPassword(value: string) {
  return [...value].length >= passwordMinimum && /[a-z]/.test(value) && /[0-9]/.test(value)
    && /[\p{P}\p{S}]/u.test(value) && !value.includes('\0') && new TextEncoder().encode(value).length <= 72;
}
