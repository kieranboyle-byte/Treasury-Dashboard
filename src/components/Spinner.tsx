/** Shared loading spinner with consistent sizing and accessible labelling. */
export function Spinner({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <div
      className={`animate-spin border-4 border-slate-700 border-t-blue-400 rounded-full ${className}`}
      role="status"
      aria-label="Loading"
    />
  );
}
