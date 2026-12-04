import React, { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import Label from './Label.jsx';
import Helper from './Helper.jsx';

export default function Input({
  label,
  icon: Icon,
  type = 'text',
  error,
  required = false,
  accentAsterisk = false,
  hint = '',
  className = 'w-full',
  inputClassName = '',
  ...props
}) {
  const generatedId = useId();
  const inputId = props.id || generatedId;
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === 'password';
  const resolvedType = isPassword && showPassword ? 'text' : type;

  return (
    <div className={className}>
      <Label htmlFor={inputId} required={required} accent={accentAsterisk}>{label}</Label>
      <div className="relative">
        {Icon && (
          <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
            <Icon size={16} />
          </span>
        )}
        <input
          type={resolvedType}
          className={`input disabled:bg-slate-50 dark:disabled:bg-zinc-900 disabled:text-slate-400 dark:disabled:text-zinc-600 disabled:cursor-not-allowed
            ${Icon ? 'pl-10' : ''}
            ${isPassword ? 'pr-10' : ''}
            ${error ? 'border-red-400 focus:ring-red-500/15 focus:border-red-400' : ''}
            ${inputClassName}`}
          {...props}
          id={inputId}
          aria-required={required || undefined}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition cursor-pointer"
          >
            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        )}
      </div>
      <Helper error={!!error}>{error || hint}</Helper>
    </div>
  );
}
