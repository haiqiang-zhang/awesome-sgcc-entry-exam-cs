import { lazy } from "react";

export const Overview = lazy(() =>
  import("./Overview").then((m) => ({ default: m.Overview })),
);
export const Library = lazy(() =>
  import("./Library").then((m) => ({ default: m.Library })),
);
export const WrongQuestions = lazy(() =>
  import("./WrongQuestions").then((m) => ({ default: m.WrongQuestions })),
);
export const Collections = lazy(() =>
  import("./Collections").then((m) => ({ default: m.Collections })),
);
export const Practice = lazy(() =>
  import("./Practice").then((m) => ({ default: m.Practice })),
);
export const Analytics = lazy(() =>
  import("./Analytics").then((m) => ({ default: m.Analytics })),
);
export const Settings = lazy(() =>
  import("./Settings").then((m) => ({ default: m.Settings })),
);

export const Simulation = lazy(() => import("./Simulation").then(m => ({ default: m.Simulation })));
