"""OpenRouter API client for making LLM requests."""

import httpx
import time
import json
from typing import List, Dict, Any, Optional, AsyncGenerator
from .config import OPENROUTER_API_KEY, OPENROUTER_API_URL

OPENROUTER_BASE_URL = "https://openrouter.ai"

_models_cache: Optional[List[Dict[str, Any]]] = None
_models_cache_time: float = 0
_MODELS_CACHE_TTL: float = 300


async def get_credits() -> Dict[str, Any]:
    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
    }
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.get(
                f"{OPENROUTER_BASE_URL}/api/v1/auth/key",
                headers=headers
            )
            response.raise_for_status()
            data = response.json().get("data", {})
            limit = data.get("limit")
            usage = data.get("usage", 0)
            remaining = (limit - usage) if limit is not None else None
            return {
                "limit": limit,
                "usage": usage,
                "remaining": remaining,
            }
    except Exception as e:
        print(f"Error fetching credits: {e}")
        return {"limit": None, "usage": 0, "remaining": None}


async def get_models() -> List[Dict[str, Any]]:
    global _models_cache, _models_cache_time
    if _models_cache is not None and (time.time() - _models_cache_time) < _MODELS_CACHE_TTL:
        return _models_cache

    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
    }
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.get(
                f"{OPENROUTER_BASE_URL}/api/v1/models",
                headers=headers
            )
            response.raise_for_status()
            raw_models = response.json().get("data", [])
            models = []
            for m in raw_models:
                pricing = m.get("pricing", {})
                model_id = m.get("id", "")
                provider = model_id.split("/")[0] if "/" in model_id else "other"
                models.append({
                    "id": model_id,
                    "name": m.get("name", model_id),
                    "provider": provider,
                    "created": m.get("created", 0),
                    "context_length": m.get("context_length", 0),
                    "pricing": {
                        "prompt": pricing.get("prompt", "0"),
                        "completion": pricing.get("completion", "0"),
                    },
                })
            _models_cache = models
            _models_cache_time = time.time()
            return models
    except Exception as e:
        print(f"Error fetching models: {e}")
        return []


async def query_model(
    model: str,
    messages: List[Dict[str, Any]],
    timeout: float = 120.0
) -> Optional[Dict[str, Any]]:
    """
    Query a single model via OpenRouter API.

    Args:
        model: OpenRouter model identifier (e.g., "openai/gpt-4o")
        messages: List of message dicts with 'role' and 'content'
        timeout: Request timeout in seconds

    Returns:
        Response dict with 'content' and optional 'reasoning_details', or None if failed
    """
    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
    }

    payload = {
        "model": model,
        "messages": messages,
    }

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(
                OPENROUTER_API_URL,
                headers=headers,
                json=payload
            )
            response.raise_for_status()

            data = response.json()
            message = data['choices'][0]['message']

            result = {
                'content': message.get('content'),
                'reasoning_details': message.get('reasoning_details')
            }

            usage = data.get('usage')
            if usage:
                result['usage'] = {
                    'prompt_tokens': usage.get('prompt_tokens', 0),
                    'completion_tokens': usage.get('completion_tokens', 0),
                    'total_tokens': usage.get('total_tokens', 0),
                }
                result['cost'] = usage.get('total_cost', 0)

            return result

    except Exception as e:
        print(f"Error querying model {model}: {e}")
        return None


async def query_model_stream(
    model: str,
    messages: List[Dict[str, Any]],
    timeout: float = 120.0
) -> AsyncGenerator[Dict[str, Any], None]:
    """
    Query a single model via OpenRouter API with streaming.

    Yields:
        {"type": "token", "token": "..."} for each content token
        {"type": "complete", "content": "full text", "usage": ..., "cost": ...} at the end
    """
    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
    }

    payload = {
        "model": model,
        "messages": messages,
        "stream": True,
    }

    full_content = ""
    usage_data = None
    cost_data = None

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream("POST", OPENROUTER_API_URL, headers=headers, json=payload) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    data_str = line[6:]
                    if data_str.strip() == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data_str)
                        choices = chunk.get("choices", [])
                        if choices:
                            delta = choices[0].get("delta", {})
                            token = delta.get("content")
                            if token:
                                full_content += token
                                yield {"type": "token", "token": token}
                        usage = chunk.get("usage")
                        if usage:
                            usage_data = {
                                "prompt_tokens": usage.get("prompt_tokens", 0),
                                "completion_tokens": usage.get("completion_tokens", 0),
                                "total_tokens": usage.get("total_tokens", 0),
                            }
                            cost_data = usage.get("total_cost", 0)
                    except json.JSONDecodeError:
                        continue

    except Exception as e:
        print(f"Error streaming model {model}: {e}")

    complete_event = {"type": "complete", "content": full_content}
    if usage_data:
        complete_event["usage"] = usage_data
    if cost_data is not None:
        complete_event["cost"] = cost_data
    yield complete_event


async def query_models_parallel(
    models: List[str],
    messages: List[Dict[str, Any]]
) -> Dict[str, Optional[Dict[str, Any]]]:
    """
    Query multiple models in parallel.

    Args:
        models: List of OpenRouter model identifiers
        messages: List of message dicts to send to each model

    Returns:
        Dict mapping model identifier to response dict (or None if failed)
    """
    import asyncio

    tasks = [query_model(model, messages) for model in models]

    responses = await asyncio.gather(*tasks)

    return {model: response for model, response in zip(models, responses)}
