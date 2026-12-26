import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  name: string;
  children: ReactNode;
  onRecover?: () => void;
  /** stays on screen under the message, so the player can still undo or open the menu */
  foot?: ReactNode;
}

/** A part of the battle that fails to draw is replaced by a message and a way to try again; the rest keeps working. */
export class InlineErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.name}]`, error, info);
  }

  recover = () => {
    this.setState({ error: null });
    this.props.onRecover?.();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <>
        <div className="panel-error" role="alert">
          <b>{this.props.name} could not be drawn</b>
          <span>{this.state.error.message || 'Unknown error'}</span>
          <button type="button" className="second-btn" onClick={this.recover}>Try again</button>
        </div>
        {this.props.foot}
      </>
    );
  }
}
