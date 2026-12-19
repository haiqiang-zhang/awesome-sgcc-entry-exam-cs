export function LaunchScreen() {
  return (
    <div className="launch-screen" role="status">
      <img
        className="launch-screen__scene"
        src="/icons/launch-scene.svg"
        width={252}
        height={190}
        fetchPriority="high"
        alt=""
      />
      <strong>
        <img src="/grid-logo.svg" width={32} height={32} alt="" />
        SGCC 刷题
      </strong>
      <div className="launch-screen__dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <span>
        {import.meta.env.MODE === "native"
          ? "正在加载本地题库…"
          : "正在加载题库…"}
      </span>
    </div>
  );
}
