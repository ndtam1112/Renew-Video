import type { ReactNode } from 'react';
import { clsx } from 'clsx';

export function cn(...values: Array<string | false | null | undefined>): string {
  return clsx(values);
}

export function Button({
  children,
  className = '',
  variant = 'primary',
}: {
  children: ReactNode;
  className?: string;
  variant?: 'primary' | 'ghost';
}) {
  const base =
    'inline-flex items-center justify-center rounded-2xl px-4 py-2 text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-sky-300/50';
  const style =
    variant === 'primary'
      ? 'bg-sky-300 text-slate-950 hover:bg-sky-200'
      : 'bg-white/5 text-white hover:bg-white/10';
  return <button className={cn(base, style, className)}>{children}</button>;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={cn('rounded-3xl border border-white/10 bg-white/[0.04] p-5', className)}>{children}</div>;
}

export function StatusBadge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'good' | 'warn' | 'bad';
}) {
  const tones = {
    neutral: 'bg-white/10 text-slate-200',
    good: 'bg-emerald-400/15 text-emerald-200',
    warn: 'bg-amber-400/15 text-amber-200',
    bad: 'bg-rose-400/15 text-rose-200',
  };
  return <span className={cn('rounded-full px-3 py-1 text-xs font-medium', tones[tone])}>{children}</span>;
}
