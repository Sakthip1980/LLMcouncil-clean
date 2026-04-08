import ReactMarkdown from 'react-markdown';
import './Stage3.css';

export default function Stage3({ finalResponse, streamingText }) {
  const isStreaming = !finalResponse && streamingText;
  const content = finalResponse ? finalResponse.response : streamingText || '';
  const model = finalResponse ? finalResponse.model : '';

  if (!finalResponse && !streamingText) {
    return null;
  }

  return (
    <div className="stage stage3">
      <h3 className="stage-title">Stage 3: Final Council Answer</h3>
      <div className="final-response">
        {model && (
          <div className="chairman-label">
            Chairman: {model.split('/')[1] || model}
          </div>
        )}
        <div className="final-text markdown-content">
          <ReactMarkdown>{content}</ReactMarkdown>
          {isStreaming && <span className="streaming-cursor" />}
        </div>
      </div>
    </div>
  );
}
