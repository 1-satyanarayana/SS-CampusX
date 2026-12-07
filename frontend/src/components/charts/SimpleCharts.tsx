import React from 'react';
import { Card } from '../ui/Primitives';

export function BarChartCard({
  title,
  subtitle,
  data,
  valuePrefix = '',
  valueSuffix = '',
}: {
  title: string;
  subtitle?: string;
  data: Array<{ label: string; value: number }>;
  valuePrefix?: string;
  valueSuffix?: string;
}) {
  const maxVal = Math.max(1, ...data.map((d) => d.value));

  return (
    <Card className="p-5">
      <div className="mb-4">
        <h3 className="text-base font-semibold text-[#0F1E3D]">{title}</h3>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {data.length === 0 ? (
        <p className="text-sm text-slate-400 py-8 text-center">No chart data available yet.</p>
      ) : (
        <div className="flex items-end gap-3 h-44 pt-4">
          {data.map((d) => {
            const pct = Math.max(6, Math.round((d.value / maxVal) * 100));
            return (
              <div key={d.label} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <span className="text-[11px] font-semibold text-slate-600">
                  {valuePrefix}
                  {d.value.toLocaleString()}
                  {valueSuffix}
                </span>
                <div className="w-full max-w-[44px] bg-slate-100 rounded-t-lg h-32 flex items-end overflow-hidden">
                  <div
                    className="w-full rounded-t-lg bg-gradient-to-t from-[#0F1E3D] to-violet-600 transition-all duration-500"
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <span className="text-[11px] text-slate-500 truncate max-w-full">{d.label}</span>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
