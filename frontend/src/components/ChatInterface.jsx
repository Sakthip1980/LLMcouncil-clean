import { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import Stage1 from './Stage1';
import Stage2 from './Stage2';
import Stage3 from './Stage3';
import ModelSelector from './ModelSelector';
import CostDisplay from './CostDisplay';
import './ChatInterface.css';

const ALLOWED_TYPES = [
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'application/pdf', 'text/plain', 'text/csv', 'text/markdown',
];
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_FILES = 5;

function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export default function ChatInterface({
  conversation,
  onSendMessage,
  isLoading,
  availableModels,
  councilModels,
  chairmanModel,
  onCouncilModelsChange,
  onChairmanModelChange,
  onToggleSidebar,
}) {
  const [input, setInput] = useState('');
  const [files, setFiles] = useState([]);
  const [fileError, setFileError] = useState('');
  const [dragging, setDragging] = useState(false);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const dragCounter = useRef(0);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [conversation]);

  const validateAndAddFiles = (newFiles) => {
    setFileError('');
    const validFiles = [];

    for (const file of newFiles) {
      if (files.length + validFiles.length >= MAX_FILES) {
        setFileError(`Maximum ${MAX_FILES} files allowed`);
        break;
      }
      if (!ALLOWED_TYPES.includes(file.type)) {
        setFileError(`Unsupported file type: ${file.name}`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE) {
        setFileError(`File too large: ${file.name} (max 10MB)`);
        continue;
      }
      validFiles.push(file);
    }

    if (validFiles.length > 0) {
      const readers = validFiles.map((file) =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const base64 = reader.result.split(',')[1];
            resolve({
              file,
              name: file.name,
              mime_type: file.type,
              size: file.size,
              data: base64,
              preview: file.type.startsWith('image/') ? reader.result : null,
            });
          };
          reader.readAsDataURL(file);
        })
      );
      Promise.all(readers).then((results) => {
        setFiles((prev) => [...prev, ...results]);
      });
    }
  };

  const removeFile = (index) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setFileError('');
  };

  const handleDragEnter = (e) => {
    e.preventDefault();
    dragCounter.current += 1;
    if (dragCounter.current === 1) setDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current === 0) setDragging(false);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    dragCounter.current = 0;
    setDragging(false);
    if (e.dataTransfer.files.length > 0) {
      validateAndAddFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if ((input.trim() || files.length > 0) && !isLoading) {
      const attachments = files.map(({ name, mime_type, size, data }) => ({
        name, mime_type, size, data,
      }));
      onSendMessage(input, attachments.length > 0 ? attachments : null);
      setInput('');
      setFiles([]);
      setFileError('');
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const handleExport = async () => {
    if (!conversation) return;
    try {
      const response = await fetch(`/api/conversations/${conversation.id}/export`);
      if (!response.ok) throw new Error('Export failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${conversation.title || 'conversation'}.md`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export error:', err);
    }
  };

  if (!conversation) {
    return (
      <div className="chat-interface">
        <div className="chat-header">
          <button className="hamburger-btn" onClick={onToggleSidebar} title="Toggle sidebar">
            <span /><span /><span />
          </button>
        </div>
        <div className="empty-state">
          <h2>Welcome to LLM Council</h2>
          <p>Create a new conversation to get started</p>
        </div>
      </div>
    );
  }

  const hasMessages = conversation.messages.length > 0;

  return (
    <div
      className="chat-interface"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {dragging && (
        <div className="drop-overlay">Drop files here</div>
      )}

      <div className="chat-header">
        <button className="hamburger-btn" onClick={onToggleSidebar} title="Toggle sidebar">
          <span /><span /><span />
        </button>
        {hasMessages && (
          <button className="export-btn" onClick={handleExport}>
            Export
          </button>
        )}
      </div>

      <ModelSelector
        availableModels={availableModels}
        councilModels={councilModels}
        chairmanModel={chairmanModel}
        onCouncilModelsChange={onCouncilModelsChange}
        onChairmanModelChange={onChairmanModelChange}
        disabled={isLoading}
      />

      <div className="messages-container">
        {!hasMessages ? (
          <div className="empty-state">
            <h2>Start a conversation</h2>
            <p>Ask a question to consult the LLM Council</p>
          </div>
        ) : (
          conversation.messages.map((msg, index) => (
            <div key={index} className="message-group">
              {msg.role === 'user' ? (
                <div className="user-message">
                  <div className="message-label">You</div>
                  <div className="message-content">
                    <div className="markdown-content">
                      <ReactMarkdown>{msg.content}</ReactMarkdown>
                    </div>
                  </div>
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="user-attachments">
                      {msg.attachments.map((att, i) => (
                        att.mime_type && att.mime_type.startsWith('image/') && att.preview ? (
                          <img key={i} src={att.preview} alt={att.name} className="attachment-thumb" />
                        ) : (
                          <div key={i} className="attachment-file">
                            {att.name}
                          </div>
                        )
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="assistant-message">
                  <div className="message-label">LLM Council</div>

                  {msg.loading?.stage1 && !msg.stage1 && !msg.streamingTokens && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Running Stage 1: Collecting individual responses...</span>
                    </div>
                  )}
                  {(msg.stage1 || msg.streamingTokens) && (
                    <Stage1 responses={msg.stage1} streamingTokens={msg.streamingTokens} />
                  )}

                  {msg.loading?.stage2 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Running Stage 2: Peer rankings...</span>
                    </div>
                  )}
                  {msg.stage2 && (
                    <Stage2
                      rankings={msg.stage2}
                      labelToModel={msg.metadata?.label_to_model}
                      aggregateRankings={msg.metadata?.aggregate_rankings}
                    />
                  )}

                  {msg.loading?.stage3 && !msg.stage3 && !msg.streamingStage3 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Running Stage 3: Final synthesis...</span>
                    </div>
                  )}
                  {(msg.stage3 || msg.streamingStage3) && (
                    <Stage3 finalResponse={msg.stage3} streamingText={msg.streamingStage3} />
                  )}

                  {msg.usage && <CostDisplay usage={msg.usage} />}
                </div>
              )}
            </div>
          ))
        )}

        {isLoading && !conversation.messages.some(m => m.loading) && (
          <div className="loading-indicator">
            <div className="spinner"></div>
            <span>Consulting the council...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <div className="input-area">
        {files.length > 0 && (
          <div className="file-previews">
            {files.map((f, i) => (
              <div key={i} className="file-preview">
                {f.preview ? (
                  <img src={f.preview} alt={f.name} />
                ) : null}
                <div className="file-preview-info">
                  <span className="file-preview-name">{f.name}</span>
                  <span className="file-preview-size">{formatFileSize(f.size)}</span>
                </div>
                <button className="file-preview-remove" onClick={() => removeFile(i)}>x</button>
              </div>
            ))}
          </div>
        )}

        {fileError && <div className="file-error">{fileError}</div>}

        <form className="input-form" onSubmit={handleSubmit}>
          <input
            type="file"
            ref={fileInputRef}
            style={{ display: 'none' }}
            multiple
            accept={ALLOWED_TYPES.join(',')}
            onChange={(e) => {
              validateAndAddFiles(Array.from(e.target.files));
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="attach-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoading}
            title="Attach files"
          >
            +
          </button>
          <textarea
            className="message-input"
            placeholder={hasMessages ? "Ask a follow-up question... (Shift+Enter for new line, Enter to send)" : "Ask your question... (Shift+Enter for new line, Enter to send)"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            rows={3}
          />
          <button
            type="submit"
            className="send-button"
            disabled={(!input.trim() && files.length === 0) || isLoading}
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
