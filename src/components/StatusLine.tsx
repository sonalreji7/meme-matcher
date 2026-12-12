/** Live-region status line (PROJECT §10/§2): screen readers announce changes. */
export function StatusLine({ text }: { text: string }) {
  return (
    <p role="status" aria-live="polite" aria-atomic="true" className="status-line">
      {text}
    </p>
  );
}
