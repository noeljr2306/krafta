import type { ButtonHTMLAttributes } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "solid" | "outline" | "quiet" | "sky" | "danger";
};

const variants = {
  solid: "border-ink bg-ink text-paper hover:bg-[#1d3f63]",
  outline: "border-ink bg-transparent text-ink hover:bg-white",
  quiet: "border-transparent bg-transparent text-ink underline underline-offset-4 hover:bg-white/60",
  sky: "border-sky bg-sky text-ink hover:bg-[#5cc8f2]",
  danger: "border-red-800 bg-red-800 text-white hover:bg-red-700",
};

export function Button({ variant = "solid", className = "", ...props }: Props) {
  return (
    <button
      {...props}
      className={`inline-flex min-h-11 items-center justify-center gap-2 border-2 px-4 py-2 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky disabled:cursor-not-allowed disabled:opacity-55 ${variants[variant]} ${className}`}
    />
  );
}
