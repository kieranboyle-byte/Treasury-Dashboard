export default function ComingSoon({ entity }: { entity: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-32 text-slate-500">
      <p className="text-xl font-semibold mb-2">{entity}</p>
      <p className="text-sm">Data for this entity is coming soon.</p>
    </div>
  );
}
