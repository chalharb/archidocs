/** A Team's code: its own `code`, else the initials of a name of two words or more, else the name's first three letters, uppercased. */
export function teamCode(t: { id: string; name: string; code?: string | null }): string {
  if (t.code) return t.code;
  const words = t.name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return (words.length > 1 ? words.map((w) => w[0]).join("").slice(0, 3) : (words[0] ?? t.id).slice(0, 3)).toUpperCase();
}
