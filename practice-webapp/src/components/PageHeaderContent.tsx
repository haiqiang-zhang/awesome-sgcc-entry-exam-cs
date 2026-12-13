import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const PageHeaderSlot = createContext<HTMLDivElement | null>(null);

/** Keep page controls with their owning page while rendering them in the shared header. */
export function PageHeaderContent({ children }: { children: ReactNode }) {
  const slot = useContext(PageHeaderSlot);
  return slot ? createPortal(children, slot) : null;
}
