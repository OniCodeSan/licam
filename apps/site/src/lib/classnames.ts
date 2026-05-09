/**
 * Tiny clsx — joins truthy class names with spaces. We don't pull in clsx
 * because the bundle budget is tight and our needs are minimal.
 */
export type ClassValue = string | number | boolean | null | undefined | ClassValue[];

export function cx(...args: ClassValue[]): string {
  const parts: string[] = [];
  const walk = (v: ClassValue): void => {
    if (!v && v !== 0) return;
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    if (typeof v === 'string' || typeof v === 'number') parts.push(String(v));
  };
  for (const a of args) walk(a);
  return parts.join(' ');
}
