import { useState, useRef, useEffect, useMemo } from 'react';
import './ModelSelector.css';

const TOP_PROVIDERS = [
  'openai', 'google', 'anthropic', 'meta-llama', 'mistralai',
  'x-ai', 'deepseek', 'qwen', 'cohere', 'amazon', 'nvidia', 'microsoft',
];

export default function ModelSelector({
  availableModels,
  councilModels,
  chairmanModel,
  onCouncilModelsChange,
  onChairmanModelChange,
  disabled,
}) {
  const [councilOpen, setCouncilOpen] = useState(false);
  const [chairmanOpen, setChairmanOpen] = useState(false);
  const [searchCouncil, setSearchCouncil] = useState('');
  const [searchChairman, setSearchChairman] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [maxInputCost, setMaxInputCost] = useState('');
  const [maxOutputCost, setMaxOutputCost] = useState('');
  const [selectedProviders, setSelectedProviders] = useState([]);
  const [sortBy, setSortBy] = useState('name');
  const councilRef = useRef(null);
  const chairmanRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (councilRef.current && !councilRef.current.contains(e.target)) {
        setCouncilOpen(false);
        setSearchCouncil('');
      }
      if (chairmanRef.current && !chairmanRef.current.contains(e.target)) {
        setChairmanOpen(false);
        setSearchChairman('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const allProviders = useMemo(() => {
    const providerSet = new Set();
    availableModels.forEach((m) => {
      if (m.provider) providerSet.add(m.provider);
    });
    const sorted = [...providerSet].sort((a, b) => {
      const aTop = TOP_PROVIDERS.indexOf(a);
      const bTop = TOP_PROVIDERS.indexOf(b);
      if (aTop !== -1 && bTop !== -1) return aTop - bTop;
      if (aTop !== -1) return -1;
      if (bTop !== -1) return 1;
      return a.localeCompare(b);
    });
    return sorted;
  }, [availableModels]);

  const toCostPerMillion = (perTokenStr) => {
    return parseFloat(perTokenStr || '0') * 1000000;
  };

  const hasPricing = (perTokenStr) => {
    return perTokenStr && perTokenStr !== '0' && parseFloat(perTokenStr) > 0;
  };

  const filteredAndSortedModels = useMemo(() => {
    let models = [...availableModels];

    if (selectedProviders.length > 0) {
      models = models.filter((m) => selectedProviders.includes(m.provider));
    }

    if (maxInputCost !== '') {
      const limit = parseFloat(maxInputCost);
      if (!isNaN(limit)) {
        models = models.filter((m) => {
          if (!hasPricing(m.pricing.prompt)) return false;
          return toCostPerMillion(m.pricing.prompt) <= limit;
        });
      }
    }

    if (maxOutputCost !== '') {
      const limit = parseFloat(maxOutputCost);
      if (!isNaN(limit)) {
        models = models.filter((m) => {
          if (!hasPricing(m.pricing.completion)) return false;
          return toCostPerMillion(m.pricing.completion) <= limit;
        });
      }
    }

    switch (sortBy) {
      case 'latest':
        models.sort((a, b) => (b.created || 0) - (a.created || 0));
        break;
      case 'cost_asc':
        models.sort((a, b) => {
          const aHas = hasPricing(a.pricing.prompt);
          const bHas = hasPricing(b.pricing.prompt);
          if (aHas && !bHas) return -1;
          if (!aHas && bHas) return 1;
          if (!aHas && !bHas) return 0;
          return toCostPerMillion(a.pricing.prompt) - toCostPerMillion(b.pricing.prompt);
        });
        break;
      case 'cost_desc':
        models.sort((a, b) => {
          const aHas = hasPricing(a.pricing.prompt);
          const bHas = hasPricing(b.pricing.prompt);
          if (aHas && !bHas) return -1;
          if (!aHas && bHas) return 1;
          if (!aHas && !bHas) return 0;
          return toCostPerMillion(b.pricing.prompt) - toCostPerMillion(a.pricing.prompt);
        });
        break;
      case 'name':
      default:
        models.sort((a, b) => a.name.localeCompare(b.name));
        break;
    }

    return models;
  }, [availableModels, selectedProviders, maxInputCost, maxOutputCost, sortBy]);

  const applySearch = (models, search) => {
    if (!search) return models;
    const lower = search.toLowerCase();
    return models.filter(
      (m) =>
        m.name.toLowerCase().includes(lower) ||
        m.id.toLowerCase().includes(lower)
    );
  };

  const filteredCouncilModels = applySearch(filteredAndSortedModels, searchCouncil);
  const filteredChairmanModels = applySearch(filteredAndSortedModels, searchChairman);

  const toggleCouncilModel = (modelId) => {
    if (councilModels.includes(modelId)) {
      onCouncilModelsChange(councilModels.filter((id) => id !== modelId));
    } else {
      onCouncilModelsChange([...councilModels, modelId]);
    }
  };

  const toggleProvider = (provider) => {
    if (selectedProviders.includes(provider)) {
      setSelectedProviders(selectedProviders.filter((p) => p !== provider));
    } else {
      setSelectedProviders([...selectedProviders, provider]);
    }
  };

  const getModelName = (modelId) => {
    const model = availableModels.find((m) => m.id === modelId);
    return model ? model.name : modelId;
  };

  const getShortName = (modelId) => {
    const parts = modelId.split('/');
    return parts.length > 1 ? parts[1] : modelId;
  };

  const activeFilterCount =
    (selectedProviders.length > 0 ? 1 : 0) +
    (maxInputCost !== '' ? 1 : 0) +
    (maxOutputCost !== '' ? 1 : 0) +
    (sortBy !== 'name' ? 1 : 0);

  const clearFilters = () => {
    setSelectedProviders([]);
    setMaxInputCost('');
    setMaxOutputCost('');
    setSortBy('name');
  };

  const formatCostDisplay = (perTokenStr) => {
    if (!hasPricing(perTokenStr)) return 'N/A';
    const perM = toCostPerMillion(perTokenStr);
    if (perM < 0.01) return `$${perM.toFixed(4)}/M`;
    if (perM < 1) return `$${perM.toFixed(2)}/M`;
    return `$${perM.toFixed(1)}/M`;
  };

  return (
    <div className="model-selector-wrapper">
      <div className="filter-toggle-bar">
        <button
          className={`filter-toggle-btn ${filtersOpen ? 'active' : ''}`}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          Filters {activeFilterCount > 0 && <span className="filter-badge">{activeFilterCount}</span>}
        </button>
        <span className="model-count">{filteredAndSortedModels.length} of {availableModels.length} models</span>
        {activeFilterCount > 0 && (
          <button className="clear-filters-btn" onClick={clearFilters}>Clear all</button>
        )}
      </div>

      {filtersOpen && (
        <div className="filters-panel">
          <div className="filter-section">
            <div className="filter-section-title">Cost per 1M tokens</div>
            <div className="cost-filters">
              <div className="cost-filter-group">
                <label className="cost-filter-label">Max Input</label>
                <div className="cost-input-wrapper">
                  <span className="cost-prefix">$</span>
                  <input
                    type="number"
                    className="cost-filter-input"
                    placeholder="e.g. 1.00"
                    value={maxInputCost}
                    onChange={(e) => setMaxInputCost(e.target.value)}
                    min="0"
                    step="0.1"
                  />
                </div>
              </div>
              <div className="cost-filter-group">
                <label className="cost-filter-label">Max Output</label>
                <div className="cost-input-wrapper">
                  <span className="cost-prefix">$</span>
                  <input
                    type="number"
                    className="cost-filter-input"
                    placeholder="e.g. 5.00"
                    value={maxOutputCost}
                    onChange={(e) => setMaxOutputCost(e.target.value)}
                    min="0"
                    step="0.1"
                  />
                </div>
              </div>
              <div className="cost-filter-group">
                <label className="cost-filter-label">Sort by</label>
                <select
                  className="sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                >
                  <option value="name">Name A-Z</option>
                  <option value="latest">Latest release</option>
                  <option value="cost_asc">Cost: low to high</option>
                  <option value="cost_desc">Cost: high to low</option>
                </select>
              </div>
            </div>
          </div>

          <div className="filter-section">
            <div className="filter-section-title">Providers</div>
            <div className="provider-chips">
              {allProviders.map((provider) => (
                <button
                  key={provider}
                  className={`provider-chip ${selectedProviders.includes(provider) ? 'active' : ''}`}
                  onClick={() => toggleProvider(provider)}
                >
                  {provider}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="model-selector">
        <div className="selector-group" ref={councilRef}>
          <label className="selector-label">Council Members</label>
          <div
            className={`selector-trigger ${disabled ? 'disabled' : ''}`}
            onClick={() => !disabled && setCouncilOpen(!councilOpen)}
          >
            <div className="selected-tags">
              {councilModels.length === 0 ? (
                <span className="placeholder">Select models...</span>
              ) : (
                councilModels.map((id) => (
                  <span key={id} className="model-tag">
                    {getShortName(id)}
                    <button
                      className="tag-remove"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCouncilModel(id);
                      }}
                    >
                      x
                    </button>
                  </span>
                ))
              )}
            </div>
            <span className="dropdown-arrow">{councilOpen ? '\u25B2' : '\u25BC'}</span>
          </div>
          {councilOpen && (
            <div className="dropdown-menu">
              <input
                type="text"
                className="dropdown-search"
                placeholder="Search models..."
                value={searchCouncil}
                onChange={(e) => setSearchCouncil(e.target.value)}
                autoFocus
              />
              <div className="dropdown-list">
                {filteredCouncilModels.map((model) => (
                  <div
                    key={model.id}
                    className={`dropdown-item ${councilModels.includes(model.id) ? 'selected' : ''}`}
                    onClick={() => toggleCouncilModel(model.id)}
                  >
                    <span className="checkbox">{councilModels.includes(model.id) ? '\u2611' : '\u2610'}</span>
                    <span className="model-name">{model.name}</span>
                    <span className="model-price-dual">
                      <span className="price-in">{formatCostDisplay(model.pricing.prompt)}</span>
                      <span className="price-sep">/</span>
                      <span className="price-out">{formatCostDisplay(model.pricing.completion)}</span>
                    </span>
                  </div>
                ))}
                {filteredCouncilModels.length === 0 && (
                  <div className="dropdown-empty">No models match filters</div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="selector-group" ref={chairmanRef}>
          <label className="selector-label">Chairman</label>
          <div
            className={`selector-trigger ${disabled ? 'disabled' : ''}`}
            onClick={() => !disabled && setChairmanOpen(!chairmanOpen)}
          >
            <span className="selected-value">
              {chairmanModel ? getModelName(chairmanModel) : 'Select chairman...'}
            </span>
            <span className="dropdown-arrow">{chairmanOpen ? '\u25B2' : '\u25BC'}</span>
          </div>
          {chairmanOpen && (
            <div className="dropdown-menu">
              <input
                type="text"
                className="dropdown-search"
                placeholder="Search models..."
                value={searchChairman}
                onChange={(e) => setSearchChairman(e.target.value)}
                autoFocus
              />
              <div className="dropdown-list">
                {filteredChairmanModels.map((model) => (
                  <div
                    key={model.id}
                    className={`dropdown-item ${chairmanModel === model.id ? 'selected' : ''}`}
                    onClick={() => {
                      onChairmanModelChange(model.id);
                      setChairmanOpen(false);
                      setSearchChairman('');
                    }}
                  >
                    <span className="model-name">{model.name}</span>
                    <span className="model-price-dual">
                      <span className="price-in">{formatCostDisplay(model.pricing.prompt)}</span>
                      <span className="price-sep">/</span>
                      <span className="price-out">{formatCostDisplay(model.pricing.completion)}</span>
                    </span>
                  </div>
                ))}
                {filteredChairmanModels.length === 0 && (
                  <div className="dropdown-empty">No models match filters</div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
