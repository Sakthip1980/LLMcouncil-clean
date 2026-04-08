import { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import ChatInterface from './components/ChatInterface';
import { api } from './api';
import './App.css';

function App() {
  const [conversations, setConversations] = useState([]);
  const [currentConversationId, setCurrentConversationId] = useState(null);
  const [currentConversation, setCurrentConversation] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [availableModels, setAvailableModels] = useState([]);
  const [councilModels, setCouncilModels] = useState([]);
  const [chairmanModel, setChairmanModel] = useState('');
  const [credits, setCredits] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 1024);

  useEffect(() => {
    loadConversations();
    loadModels();
    loadCredits();
    loadConfig();
  }, []);

  useEffect(() => {
    if (currentConversationId) {
      loadConversation(currentConversationId);
    }
  }, [currentConversationId]);

  const loadConversations = async () => {
    try {
      const convs = await api.listConversations();
      setConversations(convs);
    } catch (error) {
      console.error('Failed to load conversations:', error);
    }
  };

  const loadConversation = async (id) => {
    try {
      const conv = await api.getConversation(id);
      setCurrentConversation(conv);
    } catch (error) {
      console.error('Failed to load conversation:', error);
    }
  };

  const loadModels = async () => {
    try {
      const models = await api.getModels();
      setAvailableModels(models);
    } catch (error) {
      console.error('Failed to load models:', error);
    }
  };

  const loadCredits = async () => {
    try {
      const data = await api.getCredits();
      setCredits(data);
    } catch (error) {
      console.error('Failed to load credits:', error);
    }
  };

  const loadConfig = async () => {
    try {
      const config = await api.getConfig();
      if (councilModels.length === 0 && config.council_models) {
        setCouncilModels(config.council_models);
      }
      if (!chairmanModel && config.chairman_model) {
        setChairmanModel(config.chairman_model);
      }
    } catch (error) {
      console.error('Failed to load config:', error);
    }
  };

  const handleNewConversation = async () => {
    try {
      const newConv = await api.createConversation();
      setConversations((prev) => [
        { id: newConv.id, created_at: newConv.created_at, title: 'New Conversation', message_count: 0 },
        ...prev,
      ]);
      setCurrentConversationId(newConv.id);
    } catch (error) {
      console.error('Failed to create conversation:', error);
    }
  };

  const handleSelectConversation = (id) => {
    setCurrentConversationId(id);
    if (window.innerWidth < 1024) setSidebarOpen(false);
  };

  const handleDeleteConversations = async (ids) => {
    try {
      await api.deleteConversations(ids);
      setConversations((prev) => prev.filter((c) => !ids.includes(c.id)));
      if (ids.includes(currentConversationId)) {
        setCurrentConversationId(null);
        setCurrentConversation(null);
      }
    } catch (error) {
      console.error('Failed to delete conversations:', error);
    }
  };

  const handleRenameConversation = async (id, title) => {
    try {
      await api.renameConversation(id, title);
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title } : c))
      );
      if (id === currentConversationId) {
        setCurrentConversation((prev) => prev ? { ...prev, title } : prev);
      }
    } catch (error) {
      console.error('Failed to rename conversation:', error);
    }
  };

  const handleSendMessage = async (content, attachments) => {
    if (!currentConversationId) return;

    setIsLoading(true);
    try {
      const userMessage = { role: 'user', content };
      if (attachments && attachments.length > 0) {
        userMessage.attachments = attachments.map((a) => ({
          name: a.name,
          mime_type: a.mime_type,
          size: a.size,
          preview: a.mime_type.startsWith('image/')
            ? `data:${a.mime_type};base64,${a.data}`
            : null,
        }));
      }

      setCurrentConversation((prev) => ({
        ...prev,
        messages: [...prev.messages, userMessage],
      }));

      const assistantMessage = {
        role: 'assistant',
        stage1: null,
        stage2: null,
        stage3: null,
        metadata: null,
        usage: null,
        streamingTokens: null,
        streamingStage3: null,
        loading: {
          stage1: false,
          stage2: false,
          stage3: false,
        },
      };

      setCurrentConversation((prev) => ({
        ...prev,
        messages: [...prev.messages, assistantMessage],
      }));

      await api.sendMessageStream(
        currentConversationId,
        content,
        (eventType, event) => {
          switch (eventType) {
            case 'stage1_start':
              setCurrentConversation((prev) => {
                const messages = [...prev.messages];
                const lastMsg = { ...messages[messages.length - 1] };
                lastMsg.loading = { ...lastMsg.loading, stage1: true };
                messages[messages.length - 1] = lastMsg;
                return { ...prev, messages };
              });
              break;

            case 'stage1_token':
              setCurrentConversation((prev) => {
                const messages = [...prev.messages];
                const lastMsg = { ...messages[messages.length - 1] };
                const tokens = { ...(lastMsg.streamingTokens || {}) };
                const model = event.data.model;
                tokens[model] = (tokens[model] || '') + event.data.token;
                lastMsg.streamingTokens = tokens;
                lastMsg.loading = { ...lastMsg.loading, stage1: false };
                messages[messages.length - 1] = lastMsg;
                return { ...prev, messages };
              });
              break;

            case 'stage1_complete':
              setCurrentConversation((prev) => {
                const messages = [...prev.messages];
                const lastMsg = { ...messages[messages.length - 1] };
                lastMsg.stage1 = event.data;
                lastMsg.streamingTokens = null;
                lastMsg.loading = { ...lastMsg.loading, stage1: false };
                messages[messages.length - 1] = lastMsg;
                return { ...prev, messages };
              });
              break;

            case 'stage2_start':
              setCurrentConversation((prev) => {
                const messages = [...prev.messages];
                const lastMsg = { ...messages[messages.length - 1] };
                lastMsg.loading = { ...lastMsg.loading, stage2: true };
                messages[messages.length - 1] = lastMsg;
                return { ...prev, messages };
              });
              break;

            case 'stage2_complete':
              setCurrentConversation((prev) => {
                const messages = [...prev.messages];
                const lastMsg = { ...messages[messages.length - 1] };
                lastMsg.stage2 = event.data;
                lastMsg.metadata = event.metadata;
                lastMsg.loading = { ...lastMsg.loading, stage2: false };
                messages[messages.length - 1] = lastMsg;
                return { ...prev, messages };
              });
              break;

            case 'stage3_start':
              setCurrentConversation((prev) => {
                const messages = [...prev.messages];
                const lastMsg = { ...messages[messages.length - 1] };
                lastMsg.loading = { ...lastMsg.loading, stage3: true };
                messages[messages.length - 1] = lastMsg;
                return { ...prev, messages };
              });
              break;

            case 'stage3_token':
              setCurrentConversation((prev) => {
                const messages = [...prev.messages];
                const lastMsg = { ...messages[messages.length - 1] };
                lastMsg.streamingStage3 = (lastMsg.streamingStage3 || '') + event.data.token;
                lastMsg.loading = { ...lastMsg.loading, stage3: false };
                messages[messages.length - 1] = lastMsg;
                return { ...prev, messages };
              });
              break;

            case 'stage3_complete':
              setCurrentConversation((prev) => {
                const messages = [...prev.messages];
                const lastMsg = { ...messages[messages.length - 1] };
                lastMsg.stage3 = event.data;
                lastMsg.streamingStage3 = null;
                lastMsg.loading = { ...lastMsg.loading, stage3: false };
                messages[messages.length - 1] = lastMsg;
                return { ...prev, messages };
              });
              break;

            case 'usage':
              setCurrentConversation((prev) => {
                const messages = [...prev.messages];
                const lastMsg = { ...messages[messages.length - 1] };
                lastMsg.usage = event.data;
                messages[messages.length - 1] = lastMsg;
                return { ...prev, messages };
              });
              break;

            case 'title_complete':
              loadConversations();
              break;

            case 'complete':
              loadConversations();
              loadCredits();
              setIsLoading(false);
              break;

            case 'error':
              console.error('Stream error:', event.message);
              setIsLoading(false);
              break;

            default:
              break;
          }
        },
        { councilModels, chairmanModel, attachments }
      );
    } catch (error) {
      console.error('Failed to send message:', error);
      setCurrentConversation((prev) => ({
        ...prev,
        messages: prev.messages.slice(0, -2),
      }));
      setIsLoading(false);
    }
  };

  return (
    <div className="app">
      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <Sidebar
        conversations={conversations}
        currentConversationId={currentConversationId}
        onSelectConversation={handleSelectConversation}
        onNewConversation={() => {
          handleNewConversation();
          if (window.innerWidth < 1024) setSidebarOpen(false);
        }}
        onDeleteConversations={handleDeleteConversations}
        onRenameConversation={handleRenameConversation}
        onClose={() => setSidebarOpen(false)}
        isOpen={sidebarOpen}
        credits={credits}
      />
      <ChatInterface
        conversation={currentConversation}
        onSendMessage={handleSendMessage}
        isLoading={isLoading}
        availableModels={availableModels}
        councilModels={councilModels}
        chairmanModel={chairmanModel}
        onCouncilModelsChange={setCouncilModels}
        onChairmanModelChange={setChairmanModel}
        onToggleSidebar={() => setSidebarOpen((o) => !o)}
      />
    </div>
  );
}

export default App;
