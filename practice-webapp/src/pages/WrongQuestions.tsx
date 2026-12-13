import type { Catalog } from "../../shared/types";
import { Library } from "./Library";

/** All mistake sources use the question list, learning state and practice rounds. */
export function WrongQuestions(props: {
  catalog: Catalog;
  params: URLSearchParams;
  revision: number;
}) {
  return <Library kind="wrong" {...props} />;
}
