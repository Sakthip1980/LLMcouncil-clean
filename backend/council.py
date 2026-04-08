"""3-stage LLM Council orchestration."""

from typing import List, Dict, Any, Tuple, Optional
from .openrouter import query_models_parallel, query_model
from .config import COUNCIL_MODELS, CHAIRMAN_MODEL


def _empty_usage_summary():
    return {
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
        "total_cost": 0,
        "by_stage": {
            "stage1": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0, "cost": 0},
            "stage2": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0, "cost": 0},
            "stage3": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0, "cost": 0},
        }
    }


def _accumulate_usage(summary, stage_key, response):
    if response is None:
        return
    usage = response.get('usage')
    if usage:
        for key in ('prompt_tokens', 'completion_tokens', 'total_tokens'):
            summary[key] += usage.get(key, 0)
            summary["by_stage"][stage_key][key] += usage.get(key, 0)
    cost = response.get('cost', 0)
    if cost:
        summary["total_cost"] += cost
        summary["by_stage"][stage_key]["cost"] += cost


def _build_multimodal_content(user_query: str, attachments: Optional[List[Dict[str, Any]]] = None):
    """
    Build multimodal content array for a user message with attachments.
    Returns a string if no attachments, or a list of content parts if attachments present.
    """
    if not attachments:
        return user_query

    content_parts = []
    for att in attachments:
        mime = att.get("mime_type", "")
        if mime.startswith("image/"):
            content_parts.append({
                "type": "image_url",
                "image_url": {"url": f"data:{mime};base64,{att['data']}"}
            })
        else:
            import base64
            try:
                text_content = base64.b64decode(att["data"]).decode("utf-8", errors="replace")
            except Exception:
                text_content = "[Unable to decode file]"
            content_parts.append({
                "type": "text",
                "text": f"[File: {att['name']}]\n{text_content}"
            })
    content_parts.append({"type": "text", "text": user_query})
    return content_parts


async def stage1_collect_responses(user_query: str, conversation_history: List[Dict[str, Any]] = None, council_models: Optional[List[str]] = None, attachments: Optional[List[Dict[str, Any]]] = None) -> List[Dict[str, Any]]:
    """
    Stage 1: Collect individual responses from all council models.

    Args:
        user_query: The user's current question
        conversation_history: Previous messages in the conversation (for context)
        attachments: Optional list of attachment dicts with name, mime_type, size, data (base64)

    Returns:
        List of dicts with 'model' and 'response' keys
    """
    messages = []
    
    if conversation_history:
        for msg in conversation_history:
            if msg.get("role") == "user":
                messages.append({"role": "user", "content": msg.get("content", "")})
            elif msg.get("role") == "assistant" and msg.get("stage3"):
                synthesis = msg["stage3"].get("response", "")
                messages.append({"role": "assistant", "content": f"Previous synthesis: {synthesis}"})
    
    user_content = _build_multimodal_content(user_query, attachments)
    messages.append({"role": "user", "content": user_content})

    # Query all models in parallel
    models = council_models or COUNCIL_MODELS
    responses = await query_models_parallel(models, messages)

    stage1_results = []
    for model, response in responses.items():
        if response is not None:
            entry = {
                "model": model,
                "response": response.get('content', '')
            }
            if response.get('usage'):
                entry['usage'] = response['usage']
            if response.get('cost'):
                entry['cost'] = response['cost']
            stage1_results.append(entry)

    return stage1_results


async def stage2_collect_rankings(
    user_query: str,
    stage1_results: List[Dict[str, Any]],
    conversation_history: List[Dict[str, Any]] = None,
    council_models: Optional[List[str]] = None
) -> Tuple[List[Dict[str, Any]], Dict[str, str]]:
    """
    Stage 2: Each model ranks the anonymized responses.

    Args:
        user_query: The original user query
        stage1_results: Results from Stage 1
        conversation_history: Previous messages in the conversation (for context)

    Returns:
        Tuple of (rankings list, label_to_model mapping)
    """
    # Create anonymized labels for responses (Response A, Response B, etc.)
    labels = [chr(65 + i) for i in range(len(stage1_results))]  # A, B, C, ...

    # Create mapping from label to model name
    label_to_model = {
        f"Response {label}": result['model']
        for label, result in zip(labels, stage1_results)
    }

    # Build the ranking prompt
    responses_text = "\n\n".join([
        f"Response {label}:\n{result['response']}"
        for label, result in zip(labels, stage1_results)
    ])

    # Build context from conversation history
    context_str = ""
    if conversation_history:
        context_str = "Context from earlier in the conversation:\n"
        for msg in conversation_history:
            if msg.get("role") == "user":
                context_str += f"- User asked: {msg.get('content', '')}\n"
            elif msg.get("role") == "assistant" and msg.get("stage3"):
                context_str += f"- Council answered: {msg['stage3'].get('response', '')[:200]}...\n"
        context_str += "\n"
    
    ranking_prompt = f"""You are evaluating different responses to the following question:

{context_str}Current Question: {user_query}

Here are the responses from different models (anonymized):

{responses_text}

Your task:
1. First, evaluate each response individually. For each response, explain what it does well and what it does poorly.
2. Then, at the very end of your response, provide a final ranking.

IMPORTANT: Your final ranking MUST be formatted EXACTLY as follows:
- Start with the line "FINAL RANKING:" (all caps, with colon)
- Then list the responses from best to worst as a numbered list
- Each line should be: number, period, space, then ONLY the response label (e.g., "1. Response A")
- Do not add any other text or explanations in the ranking section

Example of the correct format for your ENTIRE response:

Response A provides good detail on X but misses Y...
Response B is accurate but lacks depth on Z...
Response C offers the most comprehensive answer...

FINAL RANKING:
1. Response C
2. Response A
3. Response B

Now provide your evaluation and ranking:"""

    # Build messages with conversation context
    messages = []
    if conversation_history:
        for msg in conversation_history:
            if msg.get("role") == "user":
                messages.append({"role": "user", "content": msg.get("content", "")})
            elif msg.get("role") == "assistant" and msg.get("stage3"):
                synthesis = msg["stage3"].get("response", "")
                messages.append({"role": "assistant", "content": f"Previous synthesis: {synthesis}"})
    
    messages.append({"role": "user", "content": ranking_prompt})

    # Get rankings from all council models in parallel
    models = council_models or COUNCIL_MODELS
    responses = await query_models_parallel(models, messages)

    stage2_results = []
    for model, response in responses.items():
        if response is not None:
            full_text = response.get('content', '')
            parsed = parse_ranking_from_text(full_text)
            entry = {
                "model": model,
                "ranking": full_text,
                "parsed_ranking": parsed
            }
            if response.get('usage'):
                entry['usage'] = response['usage']
            if response.get('cost'):
                entry['cost'] = response['cost']
            stage2_results.append(entry)

    return stage2_results, label_to_model


async def stage3_synthesize_final(
    user_query: str,
    stage1_results: List[Dict[str, Any]],
    stage2_results: List[Dict[str, Any]],
    conversation_history: List[Dict[str, Any]] = None,
    chairman_model: Optional[str] = None
) -> Dict[str, Any]:
    """
    Stage 3: Chairman synthesizes final response.

    Args:
        user_query: The original user query
        stage1_results: Individual model responses from Stage 1
        stage2_results: Rankings from Stage 2
        conversation_history: Previous messages in the conversation (for context)

    Returns:
        Dict with 'model' and 'response' keys
    """
    # Build comprehensive context for chairman
    stage1_text = "\n\n".join([
        f"Model: {result['model']}\nResponse: {result['response']}"
        for result in stage1_results
    ])

    stage2_text = "\n\n".join([
        f"Model: {result['model']}\nRanking: {result['ranking']}"
        for result in stage2_results
    ])

    # Build context from conversation history
    context_str = ""
    if conversation_history:
        context_str = "Previous conversation context:\n"
        for msg in conversation_history:
            if msg.get("role") == "user":
                context_str += f"- User: {msg.get('content', '')}\n"
            elif msg.get("role") == "assistant" and msg.get("stage3"):
                context_str += f"- Council: {msg['stage3'].get('response', '')[:300]}...\n"
        context_str += "\n"
    
    chairman_prompt = f"""You are the Chairman of an LLM Council. Multiple AI models have provided responses to a user's question, and then ranked each other's responses.

{context_str}Current Question: {user_query}

STAGE 1 - Individual Responses:
{stage1_text}

STAGE 2 - Peer Rankings:
{stage2_text}

Your task as Chairman is to synthesize all of this information into a single, comprehensive, accurate answer to the user's original question. Consider:
- The individual responses and their insights
- The peer rankings and what they reveal about response quality
- Any patterns of agreement or disagreement

Provide a clear, well-reasoned final answer that represents the council's collective wisdom:"""

    # Build messages with conversation context
    messages = []
    if conversation_history:
        for msg in conversation_history:
            if msg.get("role") == "user":
                messages.append({"role": "user", "content": msg.get("content", "")})
            elif msg.get("role") == "assistant" and msg.get("stage3"):
                synthesis = msg["stage3"].get("response", "")
                messages.append({"role": "assistant", "content": f"Previous synthesis: {synthesis}"})
    
    messages.append({"role": "user", "content": chairman_prompt})

    # Query the chairman model
    model = chairman_model or CHAIRMAN_MODEL
    response = await query_model(model, messages)

    if response is None:
        return {
            "model": model,
            "response": "Error: Unable to generate final synthesis."
        }

    result = {
        "model": model,
        "response": response.get('content', '')
    }
    if response.get('usage'):
        result['usage'] = response['usage']
    if response.get('cost'):
        result['cost'] = response['cost']

    return result


def parse_ranking_from_text(ranking_text: str) -> List[str]:
    """
    Parse the FINAL RANKING section from the model's response.

    Args:
        ranking_text: The full text response from the model

    Returns:
        List of response labels in ranked order
    """
    import re

    # Look for "FINAL RANKING:" section
    if "FINAL RANKING:" in ranking_text:
        # Extract everything after "FINAL RANKING:"
        parts = ranking_text.split("FINAL RANKING:")
        if len(parts) >= 2:
            ranking_section = parts[1]
            # Try to extract numbered list format (e.g., "1. Response A")
            # This pattern looks for: number, period, optional space, "Response X"
            numbered_matches = re.findall(r'\d+\.\s*Response [A-Z]', ranking_section)
            if numbered_matches:
                # Extract just the "Response X" part
                return [re.search(r'Response [A-Z]', m).group() for m in numbered_matches]

            # Fallback: Extract all "Response X" patterns in order
            matches = re.findall(r'Response [A-Z]', ranking_section)
            return matches

    # Fallback: try to find any "Response X" patterns in order
    matches = re.findall(r'Response [A-Z]', ranking_text)
    return matches


def calculate_aggregate_rankings(
    stage2_results: List[Dict[str, Any]],
    label_to_model: Dict[str, str]
) -> List[Dict[str, Any]]:
    """
    Calculate aggregate rankings across all models.

    Args:
        stage2_results: Rankings from each model
        label_to_model: Mapping from anonymous labels to model names

    Returns:
        List of dicts with model name and average rank, sorted best to worst
    """
    from collections import defaultdict

    # Track positions for each model
    model_positions = defaultdict(list)

    for ranking in stage2_results:
        ranking_text = ranking['ranking']

        # Parse the ranking from the structured format
        parsed_ranking = parse_ranking_from_text(ranking_text)

        for position, label in enumerate(parsed_ranking, start=1):
            if label in label_to_model:
                model_name = label_to_model[label]
                model_positions[model_name].append(position)

    # Calculate average position for each model
    aggregate = []
    for model, positions in model_positions.items():
        if positions:
            avg_rank = sum(positions) / len(positions)
            aggregate.append({
                "model": model,
                "average_rank": round(avg_rank, 2),
                "rankings_count": len(positions)
            })

    # Sort by average rank (lower is better)
    aggregate.sort(key=lambda x: x['average_rank'])

    return aggregate


async def generate_conversation_title(user_query: str) -> str:
    """
    Generate a short title for a conversation based on the first user message.

    Args:
        user_query: The first user message

    Returns:
        A short title (3-5 words)
    """
    title_prompt = f"""Generate a very short title (3-5 words maximum) that summarizes the following question.
The title should be concise and descriptive. Do not use quotes or punctuation in the title.

Question: {user_query}

Title:"""

    messages = [{"role": "user", "content": title_prompt}]

    # Use gemini-2.5-flash for title generation (fast and cheap)
    response = await query_model("google/gemini-2.5-flash", messages, timeout=30.0)

    if response is None:
        # Fallback to a generic title
        return "New Conversation"

    title = response.get('content', 'New Conversation').strip()

    # Clean up the title - remove quotes, limit length
    title = title.strip('"\'')

    # Truncate if too long
    if len(title) > 50:
        title = title[:47] + "..."

    return title


async def run_full_council(user_query: str, conversation_history: List[Dict[str, Any]] = None, council_models: Optional[List[str]] = None, chairman_model: Optional[str] = None, attachments: Optional[List[Dict[str, Any]]] = None) -> Tuple[List, List, Dict, Dict]:
    """
    Run the complete 3-stage council process.

    Args:
        user_query: The user's question
        conversation_history: Previous messages in the conversation (for context)
        council_models: Optional list of model IDs for council members (falls back to config defaults)
        chairman_model: Optional model ID for the chairman (falls back to config default)
        attachments: Optional list of attachment dicts for multimodal support

    Returns:
        Tuple of (stage1_results, stage2_results, stage3_result, metadata)
    """
    usage_summary = _empty_usage_summary()

    stage1_results = await stage1_collect_responses(user_query, conversation_history, council_models=council_models, attachments=attachments)

    if not stage1_results:
        return [], [], {
            "model": "error",
            "response": "All models failed to respond. Please try again."
        }, {}

    for r in stage1_results:
        _accumulate_usage(usage_summary, "stage1", r)

    stage2_results, label_to_model = await stage2_collect_rankings(user_query, stage1_results, conversation_history, council_models=council_models)
    aggregate_rankings = calculate_aggregate_rankings(stage2_results, label_to_model)

    for r in stage2_results:
        _accumulate_usage(usage_summary, "stage2", r)

    stage3_result = await stage3_synthesize_final(
        user_query,
        stage1_results,
        stage2_results,
        conversation_history,
        chairman_model=chairman_model
    )

    _accumulate_usage(usage_summary, "stage3", stage3_result)

    metadata = {
        "label_to_model": label_to_model,
        "aggregate_rankings": aggregate_rankings,
        "usage": usage_summary
    }

    return stage1_results, stage2_results, stage3_result, metadata
