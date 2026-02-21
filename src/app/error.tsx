"use client";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  return (
    <div className="flex flex-col items-center justify-center py-32" role="alert">
      <p className="text-6xl font-bold text-red-500 mb-4">Error</p>
      <p className="text-xl font-semibold text-slate-200 mb-2">
        Something went wrong
      </p>
      <p className="text-sm text-slate-400 mb-6 max-w-md text-center">
        {error.message || "An unexpected error occurred. Please try again."}
      </p>
      <button
        onClick={reset}
        className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-500 transition-colors"
      >
        Try Again
      </button>
    </div>
  );
}
