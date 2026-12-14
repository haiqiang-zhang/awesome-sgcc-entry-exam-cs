export function LaunchScreen() {
  return (
    <div className="launch-screen" role="status">
      <img
        className="launch-screen__logo"
        src="/grid-logo.svg"
        width={68}
        height={68}
        alt=""
      />
      <strong>SGCC 刷题</strong>
      <span>
        {import.meta.env.MODE === "native"
          ? "正在加载本地题库…"
          : "正在加载题库…"}
      </span>
      <div className="launch-screen__bar" aria-hidden="true" />
    </div>
  );
}
