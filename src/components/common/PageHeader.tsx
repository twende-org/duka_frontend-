import React from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export default function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <div className={cn("page-header flex flex-wrap items-center justify-between gap-x-4 gap-y-3 fade-in-up", className)}>
      <div className="min-w-0">
        <h1 className="page-title">{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && (
        <div className="ms-auto flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
          {actions}
        </div>
      )}
    </div>
  );
}
