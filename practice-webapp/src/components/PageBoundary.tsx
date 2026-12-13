import { Component, type ReactNode } from "react";
import { ErrorState } from "./Common";

/** A failed/obsolete lazy chunk must not take down navigation or a saved round. */
export class PageBoundary extends Component<
  { children: ReactNode; route: string },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  componentDidUpdate(previous: { route: string }) {
    if (previous.route !== this.props.route && this.state.error)
      this.setState({ error: false });
  }
  render() {
    return this.state.error ? (
      <ErrorState
        message="页面加载失败，请刷新后重试。"
        retry={() => window.location.reload()}
      />
    ) : (
      this.props.children
    );
  }
}
