"use client";

interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
}

export default function ErrorBanner({ message, onRetry }: ErrorBannerProps) {
  return (
    <div role="alert" className="bg-red-900/30 border border-red-700 rounded-lg p-4 text-center">
      <p className="text-red-300 text-sm font-medium">{message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-2 px-4 py-1.5 text-sm font-medium text-white bg-red-700 rounded-md hover:bg-red-600 transition-colors"
        >
          Retry
        </button>
      )}
    </div>
  );
}
