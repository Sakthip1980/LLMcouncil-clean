import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import './Stage1.css';

export default function Stage1({ responses, streamingTokens }) {
  const [activeTab, setActiveTab] = useState(0);

  if ((!responses || responses.length === 0) && !streamingTokens) {
    return null;
  }

  const models = responses
    ? responses.map((r) => r.model)
    : Object.keys(streamingTokens || {});

  if (models.length === 0) return null;

  const activeModel = models[activeTab] || models[0];

  const getContent = () => {
    if (responses && responses[activeTab]) {
      return responses[activeTab].response;
    }
    if (streamingTokens && streamingTokens[activeModel]) {
      return streamingTokens[activeModel];
    }
    return '';
  };

  const isStreaming = !responses && streamingTokens;

  return (
    <div className="stage stage1">
      <h3 className="stage-title">Stage 1: Individual Responses</h3>

      <div className="tabs">
        {models.map((model, index) => (
          <button
            key={index}
            className={`tab ${activeTab === index ? 'active' : ''}`}
            onClick={() => setActiveTab(index)}
          >
            {model.split('/')[1] || model}
          </button>
        ))}
      </div>

      <div className="tab-content">
        <div className="model-name">{activeModel}</div>
        <div className="response-text markdown-content">
          <ReactMarkdown>{getContent()}</ReactMarkdown>
          {isStreaming && <span className="streaming-cursor" />}
        </div>
      </div>
    </div>
  );
}
