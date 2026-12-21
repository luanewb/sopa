import { Hammer, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';

interface ComingSoonPageProps {
  title: string;
  phase: string;
  version: string;
  features: string[];
}

export default function ComingSoonPage({
  title,
  phase,
  version,
  features,
}: ComingSoonPageProps) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-2xl mx-auto text-center">
      <div className="w-14 h-14 rounded-2xl bg-blue-50 text-[#0088ff] flex items-center justify-center mx-auto mb-4">
        <Hammer className="w-7 h-7" />
      </div>
      <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-semibold mb-3">
        <span>{phase}</span>
        <span>•</span>
        <span>{version}</span>
      </div>
      <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
      <p className="text-sm text-slate-500 mt-2">
        Cơ sở dữ liệu cho phân hệ này đã được tạo sẵn trong Cloudflare D1. Các tính năng sẽ được
        triển khai ở {phase}:
      </p>
      <ul className="mt-6 text-left bg-slate-50 rounded-xl p-5 space-y-2 text-sm text-slate-700">
        {features.map((f) => (
          <li key={f} className="flex items-start gap-2">
            <span className="text-[#0088ff] font-bold">•</span>
            <span>{f}</span>
          </li>
        ))}
      </ul>
      <Link
        to="/"
        className="mt-6 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0088ff] hover:bg-[#0070d6] text-white text-sm font-semibold transition"
      >
        <ArrowLeft className="w-4 h-4" />
        Quay về Tổng quan
      </Link>
    </div>
  );
}
