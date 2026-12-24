/**
 * PageBoundary: when a page can't be opened (its code didn't download, or it failed while drawing), shows a message with
 * a Try again button in its place. Without it React removes the whole site and leaves a white screen. Module:
 * components/common. Used twice: inside the store's frame (layout/AppLayout.tsx), so the header and footer stay, and
 * around every other area (App.tsx, fullScreen).
 * Props: at (the current address: going to another page clears the message), fullScreen, children.
 * A class, because React offers this only to class components. Try again reloads: a failed download is remembered until then.
 */
import { Component, type ReactNode } from "react";
import { CloudOff } from "lucide-react";
import PageNote from "./PageNote";

interface Props { at: string; fullScreen?: boolean; children: ReactNode }

export default class PageBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidUpdate(previous: Props) {
    if (this.state.failed && previous.at !== this.props.at) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={this.props.fullScreen ? "grid min-h-dvh place-items-center p-4" : "store-container py-10"}>
        <PageNote alert icon={CloudOff} title="This page didn't open" text="Please try again. If it keeps happening, check your internet connection."
          action={{ label: "Try again", onClick: () => window.location.reload() }} />
      </div>
    );
  }
}
