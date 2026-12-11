/** A label that changes in place (Copy → Copied) at the width of its longest form, so nothing beside it moves. */
export function Steady({ text, forms, className }: { text: string; forms: string[]; className?: string }) {
  return (
    <span className={className ? `arc-steady ${className}` : "arc-steady"}>
      {forms.map((form) => (
        <span key={form} aria-hidden={form !== text || undefined}>
          {form}
        </span>
      ))}
    </span>
  );
}
