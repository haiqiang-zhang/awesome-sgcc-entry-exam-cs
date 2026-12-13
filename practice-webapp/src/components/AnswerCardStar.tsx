import { Star } from "lucide-react";
import "./AnswerCardStar.css";

export function AnswerCardStar({ outline = false }: { outline?: boolean }) {
  return (
    <Star
      className="answer-card-star"
      aria-hidden="true"
      size={12}
      strokeWidth={2.25}
      fill={outline ? "none" : "currentColor"}
    />
  );
}
