import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center py-32 text-slate-500">
      <p className="text-6xl font-bold text-slate-600 mb-4">404</p>
      <p className="text-xl font-semibold mb-2">Page not found</p>
      <p className="text-sm mb-6">The page you are looking for does not exist.</p>
      <Link
        href="/"
        className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-500 transition-colors"
      >
        Back to Dashboard
      </Link>
    </div>
  );
}
