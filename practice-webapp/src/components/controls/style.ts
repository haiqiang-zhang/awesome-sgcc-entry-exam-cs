import type { CSSProperties } from "react";

export type ControlStyle = Record<string, unknown>;
export function controlStyle(sx?: ControlStyle): CSSProperties {
  const style: CSSProperties = {};
  if (!sx) return style;
  const spacing: Record<string, keyof CSSProperties> = {
    mt: "marginTop",
    mb: "marginBottom",
    ml: "marginLeft",
    mr: "marginRight",
    my: "marginBlock",
    mx: "marginInline",
    pt: "paddingTop",
    pb: "paddingBottom",
  };
  for (const [key, value] of Object.entries(sx)) {
    if (typeof value !== "number" && typeof value !== "string") continue;
    const name = spacing[key] ?? (key === "bgcolor" ? "backgroundColor" : key);
    Object.assign(style, {
      [name]: spacing[key] && typeof value === "number" ? value * 8 : value,
    });
  }
  return style;
}
