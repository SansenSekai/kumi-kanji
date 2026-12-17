import { Component, type ReactNode } from 'react'

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="empty">
        <h2>Что-то пошло не так</h2>
        <pre className="error-text">{error.message}</pre>
        <button className="btn" onClick={() => location.reload()}>
          Перезагрузить
        </button>
      </div>
    )
  }
}
