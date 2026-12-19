import "./PastExamMark.css";

/** A fixed bank identifier. Selection and favorites have their own controls. */
export function PastExamMark() {
  return (
    <svg
      className="past-exam-mark"
      viewBox="0 0 20 22"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#12634E"
        d="M2 4a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v15.6a1.1 1.1 0 0 1-1.63.96L10 17l-6.37 3.56A1.1 1.1 0 0 1 2 19.6Z"
      />
      <path fill="#218369" d="M2 4a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v1L2 13Z" />
      <path
        fill="#FFE3A0"
        stroke="#FFE3A0"
        strokeWidth=".85"
        strokeLinejoin="round"
        d="m10 4.55 1.54 3.16 3.48.49-2.52 2.45.6 3.46L10 12.47l-3.1 1.64.6-3.46L4.98 8.2l3.48-.49Z"
      />
    </svg>
  );
}
