/**
 * lib/utils.ts
 * Utilitaires partagés, sans dépendance externe.
 */

type ClassValue = string | number | false | null | undefined | ClassValue[];

/**
 * Assemble des classes conditionnelles (façon `clsx`), sans dépendance.
 * Les valeurs fausses sont ignorées ; les tableaux sont aplatis.
 */
export function cn(...inputs: ClassValue[]): string {
  const out: string[] = [];
  const walk = (value: ClassValue): void => {
    if (!value && value !== 0) return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    out.push(String(value));
  };
  inputs.forEach(walk);
  return out.join(" ");
}
