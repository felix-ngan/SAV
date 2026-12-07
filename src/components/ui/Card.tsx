import React from "react";

export function Card({
  children,
  className = "",
  ariaLabelledBy,
}: {
  children: React.ReactNode;
  className?: string;
  ariaLabelledBy?: string;
}) {
  return (
    <section
      aria-labelledby={ariaLabelledBy}
      className={`bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4 ${className}`}
    >
      {children}
    </section>
  );
}

export function Icon({ name, className = "text-[18px]" }: { name: string; className?: string }) {
  return (
    <span className={`material-symbols-outlined ${className}`} aria-hidden="true">
      {name}
    </span>
  );
}
