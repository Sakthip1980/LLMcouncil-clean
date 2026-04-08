import { useState, useEffect, useRef } from 'react';
import './Sidebar.css';

function RenameInput({ initialValue, onSave, onCancel }) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      const trimmed = value.trim();
      if (trimmed) onSave(trimmed);
      else onCancel();
    } else if (e.key === 'Escape') {
      onCancel();
    }
  };

  const handleBlur = () => {
    const trimmed = value.trim();
    if (trimmed && trimmed !== initialValue) onSave(trimmed);
    else onCancel();
  };

  return (
    <input
      ref={inputRef}
      className="rename-input"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      onClick={(e) => e.stopPropagation()}
    />
  );
}

export default function Sidebar({
  conversations,
  currentConversationId,
  onSelectConversation,
  onNewConversation,
  onDeleteConversations,
  onRenameConversation,
  onClose,
  isOpen,
  credits,
}) {
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('theme') || 'light';
  });
  const [search, setSearch] = useState('');
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [renamingId, setRenamingId] = useState(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const formatCredits = (value) => {
    if (value === null || value === undefined) return '--';
    return `$${value.toFixed(2)}`;
  };

  const filteredConversations = conversations.filter((conv) =>
    (conv.title || 'New Conversation').toLowerCase().includes(search.toLowerCase())
  );

  const enterSelectMode = () => {
    setSelectMode(true);
    setSelected(new Set());
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelected(new Set());
  };

  const toggleSelected = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    if (selected.size === 0) return;
    const ids = Array.from(selected);
    exitSelectMode();
    await onDeleteConversations(ids);
  };

  const handleConversationClick = (conv) => {
    if (selectMode) {
      toggleSelected(conv.id);
    } else {
      onSelectConversation(conv.id);
    }
  };

  const handleRename = (id, newTitle) => {
    setRenamingId(null);
    onRenameConversation(id, newTitle);
  };

  const handleRenameCancel = () => {
    setRenamingId(null);
  };

  return (
    <div className={`sidebar ${isOpen ? 'sidebar-open' : ''}`}>
      <div className="sidebar-header">
        <div className="sidebar-header-top">
          <h1>LLM Council</h1>
          <div className="sidebar-header-controls">
            <button className="theme-toggle" onClick={toggleTheme} title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}>
              {theme === 'light' ? '\u263E' : '\u2600'}
            </button>
            <button className="sidebar-close-btn" onClick={onClose} title="Close sidebar">
              &#x2715;
            </button>
          </div>
        </div>
        <button className="new-conversation-btn" onClick={onNewConversation}>
          + New Conversation
        </button>
      </div>

      {credits && (
        <div className="credits-display">
          <div className="credits-label">OpenRouter Credits</div>
          <div className="credits-row">
            <span className="credits-remaining">{formatCredits(credits.remaining)}</span>
            <span className="credits-total">/ {formatCredits(credits.limit)}</span>
          </div>
          <div className="credits-bar">
            <div
              className="credits-bar-fill"
              style={{
                width: credits.limit
                  ? `${Math.max(0, Math.min(100, (credits.remaining / credits.limit) * 100))}%`
                  : '0%',
              }}
            />
          </div>
        </div>
      )}

      <div className="search-container">
        <input
          type="text"
          className="search-input"
          placeholder="Search conversations..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="list-toolbar">
        {selectMode ? (
          <>
            <span className="selection-count">{selected.size} selected</span>
            <div className="toolbar-actions">
              <button
                className="toolbar-btn delete-btn"
                onClick={handleDeleteSelected}
                disabled={selected.size === 0}
              >
                Delete ({selected.size})
              </button>
              <button className="toolbar-btn cancel-btn" onClick={exitSelectMode}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <button className="toolbar-btn select-btn" onClick={enterSelectMode}>
            Select
          </button>
        )}
      </div>

      <div className="conversation-list">
        {filteredConversations.length === 0 ? (
          <div className="no-conversations">
            {search ? 'No conversations found' : 'No conversations yet'}
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const isActive = conv.id === currentConversationId;
            const isSelected = selected.has(conv.id);
            const isRenaming = renamingId === conv.id;
            const title = conv.title || 'New Conversation';

            return (
              <div
                key={conv.id}
                className={`conversation-item ${isActive ? 'active' : ''} ${isSelected ? 'selected' : ''}`}
                onClick={() => handleConversationClick(conv)}
              >
                {selectMode && (
                  <div className={`conv-checkbox ${isSelected ? 'checked' : ''}`}>
                    {isSelected && <span className="checkmark">&#10003;</span>}
                  </div>
                )}

                <div className="conv-content">
                  {isRenaming ? (
                    <RenameInput
                      initialValue={title}
                      onSave={(newTitle) => handleRename(conv.id, newTitle)}
                      onCancel={handleRenameCancel}
                    />
                  ) : (
                    <div
                      className="conversation-title"
                      onDoubleClick={(e) => {
                        if (!selectMode) {
                          e.stopPropagation();
                          setRenamingId(conv.id);
                        }
                      }}
                    >
                      {title}
                    </div>
                  )}
                  <div className="conversation-meta">
                    {conv.message_count} messages
                  </div>
                </div>

                {!selectMode && !isRenaming && (
                  <button
                    className="rename-btn"
                    title="Rename"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenamingId(conv.id);
                    }}
                  >
                    &#9998;
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
