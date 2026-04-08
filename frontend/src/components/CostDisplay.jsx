import './CostDisplay.css';

export default function CostDisplay({ usage }) {
  if (!usage) return null;

  const formatCost = (cost) => {
    if (cost === 0 || cost === undefined || cost === null) return '$0.00';
    if (cost < 0.01) return `$${cost.toFixed(6)}`;
    return `$${cost.toFixed(4)}`;
  };

  const formatTokens = (count) => {
    if (!count) return '0';
    if (count >= 1000) return `${(count / 1000).toFixed(1)}k`;
    return count.toString();
  };

  return (
    <div className="cost-display">
      <div className="cost-header">Prompt Cost</div>
      <div className="cost-details">
        <div className="cost-total">
          <span className="cost-label">Total Cost</span>
          <span className="cost-value">{formatCost(usage.total_cost)}</span>
        </div>
        <div className="cost-tokens">
          <span className="token-item">
            <span className="token-label">Prompt</span>
            <span className="token-value">{formatTokens(usage.prompt_tokens)}</span>
          </span>
          <span className="token-item">
            <span className="token-label">Completion</span>
            <span className="token-value">{formatTokens(usage.completion_tokens)}</span>
          </span>
          <span className="token-item">
            <span className="token-label">Total</span>
            <span className="token-value">{formatTokens(usage.total_tokens)}</span>
          </span>
        </div>
        {usage.by_stage && (
          <div className="cost-breakdown">
            <div className="breakdown-row">
              <span className="breakdown-label">Stage 1 (Responses)</span>
              <span className="breakdown-value">{formatCost(usage.by_stage.stage1?.cost)}</span>
            </div>
            <div className="breakdown-row">
              <span className="breakdown-label">Stage 2 (Rankings)</span>
              <span className="breakdown-value">{formatCost(usage.by_stage.stage2?.cost)}</span>
            </div>
            <div className="breakdown-row">
              <span className="breakdown-label">Stage 3 (Synthesis)</span>
              <span className="breakdown-value">{formatCost(usage.by_stage.stage3?.cost)}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
