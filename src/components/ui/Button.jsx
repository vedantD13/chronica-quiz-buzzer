import React from 'react';

const VARIANTS = {
  primary:
    'bg-gold text-navy hover:bg-gold-dark focus-visible:ring-gold/50 font-semibold shadow-sm',
  navy: 'bg-navy text-ivory hover:bg-navy-light focus-visible:ring-navy/40 font-semibold shadow-sm',
  burgundy:
    'bg-burgundy text-ivory hover:bg-[#5B2531] focus-visible:ring-burgundy/40 font-semibold shadow-sm',
  success:
    'bg-success text-ivory hover:bg-[#126D4B] focus-visible:ring-success/40 font-semibold shadow-sm',
  danger:
    'bg-danger text-ivory hover:bg-[#BE3A3A] focus-visible:ring-danger/40 font-semibold shadow-sm',
  outline:
    'border border-navy/20 bg-ivory text-navy hover:bg-parchment-dark/60 focus-visible:ring-gold/40 font-medium',
  ghost:
    'bg-transparent text-navy hover:bg-navy/5 focus-visible:ring-navy/20 font-medium',
};

const SIZES = {
  sm: 'px-3 py-1.5 text-xs rounded-lg gap-1.5',
  md: 'px-4 py-2.5 text-sm rounded-lg gap-2',
  lg: 'px-6 py-3.5 text-base rounded-xl gap-2.5',
  xl: 'px-7 py-4 text-lg rounded-xl gap-3',
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  disabled = false,
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`inline-flex items-center justify-center transition-colors duration-150 focus:outline-none focus-visible:ring-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        VARIANTS[variant] || VARIANTS.primary
      } ${SIZES[size] || SIZES.md} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
