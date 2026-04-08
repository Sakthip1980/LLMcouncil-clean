"""FastAPI backend for LLM Council."""

from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, Response, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import List, Dict, Any, Optional
import uuid
import json
import asyncio
import base64
import os
import pathlib

from . import storage
from .council import run_full_council, generate_conversation_title, stage1_collect_responses, stage2_collect_rankings, stage3_synthesize_final, calculate_aggregate_rankings, _empty_usage_summary, _accumulate_usage, _build_multimodal_content
from .openrouter import get_credits, get_models, query_model_stream
from .config import COUNCIL_MODELS, CHAIRMAN_MODEL

app = FastAPI(title="LLM Council API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ALLOWED_UPLOAD_TYPES = {
    "image/jpeg", "image/png", "image/gif", "image/webp",
    "application/pdf", "text/plain", "text/csv", "text/markdown",
}
MAX_UPLOAD_SIZE = 10 * 1024 * 1024


class CreateConversationRequest(BaseModel):
    """Request to create a new conversation."""
    pass


class SendMessageRequest(BaseModel):
    """Request to send a message in a conversation."""
    content: str
    council_models: Optional[List[str]] = None
    chairman_model: Optional[str] = None
    attachments: Optional[List[Dict[str, Any]]] = None


class ConversationMetadata(BaseModel):
    """Conversation metadata for list view."""
    id: str
    created_at: str
    title: str
    message_count: int


class Conversation(BaseModel):
    """Full conversation with all messages."""
    id: str
    created_at: str
    title: str
    messages: List[Dict[str, Any]]


@app.get("/")
async def root():
    """Serve the frontend or health check."""
    index = pathlib.Path(__file__).parent.parent / "frontend" / "dist" / "index.html"
    if index.exists():
        return FileResponse(str(index))
    return {"status": "ok", "service": "LLM Council API"}


@app.get("/api/config")
async def api_config():
    return {
        "council_models": COUNCIL_MODELS,
        "chairman_model": CHAIRMAN_MODEL,
    }


@app.get("/api/credits")
async def api_credits():
    return await get_credits()


@app.get("/api/models")
async def api_models():
    return await get_models()


@app.post("/api/upload")
async def upload_file(file: UploadFile = File(...)):
    """Upload a file and return its base64 encoded content."""
    if file.content_type not in ALLOWED_UPLOAD_TYPES:
        raise HTTPException(status_code=400, detail=f"File type {file.content_type} not allowed")

    content = await file.read()
    if len(content) > MAX_UPLOAD_SIZE:
        raise HTTPException(status_code=400, detail="File too large (max 10MB)")

    encoded = base64.b64encode(content).decode("utf-8")

    return {
        "name": file.filename,
        "mime_type": file.content_type,
        "size": len(content),
        "data": encoded,
    }


@app.get("/api/conversations", response_model=List[ConversationMetadata])
async def list_conversations():
    """List all conversations (metadata only)."""
    return storage.list_conversations()


@app.post("/api/conversations", response_model=Conversation)
async def create_conversation(request: CreateConversationRequest):
    """Create a new conversation."""
    conversation_id = str(uuid.uuid4())
    conversation = storage.create_conversation(conversation_id)
    return conversation


@app.get("/api/conversations/{conversation_id}", response_model=Conversation)
async def get_conversation(conversation_id: str):
    """Get a specific conversation with all its messages."""
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conversation


@app.delete("/api/conversations/{conversation_id}")
async def delete_conversation(conversation_id: str):
    """Delete a single conversation."""
    deleted = storage.delete_conversation(conversation_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {"deleted": conversation_id}


class DeleteConversationsRequest(BaseModel):
    ids: List[str]


@app.post("/api/conversations/delete-batch")
async def delete_conversations_batch(request: DeleteConversationsRequest):
    """Delete multiple conversations at once."""
    deleted = []
    not_found = []
    for conv_id in request.ids:
        if storage.delete_conversation(conv_id):
            deleted.append(conv_id)
        else:
            not_found.append(conv_id)
    return {"deleted": deleted, "not_found": not_found}


class RenameTitleRequest(BaseModel):
    title: str


@app.patch("/api/conversations/{conversation_id}/title")
async def rename_conversation(conversation_id: str, request: RenameTitleRequest):
    """Rename a conversation."""
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    title = request.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Title cannot be empty")
    storage.update_conversation_title(conversation_id, title)
    return {"id": conversation_id, "title": title}


@app.get("/api/conversations/{conversation_id}/export")
async def export_conversation(conversation_id: str):
    """Export a conversation as a downloadable Markdown file."""
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")

    title = conversation.get("title", "Conversation")
    created = conversation.get("created_at", "")
    lines = [f"# {title}", f"*Exported: {created}*", ""]

    messages = conversation.get("messages", [])
    i = 0
    while i < len(messages):
        msg = messages[i]
        if msg.get("role") == "user":
            lines.append("## You")
            lines.append("")
            lines.append(msg.get("content", ""))
            if msg.get("attachments"):
                lines.append("")
                for att in msg["attachments"]:
                    lines.append(f"*Attached: {att.get('name', 'file')} ({att.get('mime_type', '')})*")
            lines.append("")

            if i + 1 < len(messages) and messages[i + 1].get("role") == "assistant":
                i += 1
                assistant = messages[i]
                stage3 = assistant.get("stage3", {})
                lines.append("## Council Response")
                lines.append("")
                lines.append(stage3.get("response", ""))
                lines.append("")

                stage1 = assistant.get("stage1", [])
                if stage1:
                    lines.append("<details>")
                    lines.append("<summary>Stage 1: Individual Model Responses</summary>")
                    lines.append("")
                    for r in stage1:
                        lines.append(f"### {r.get('model', 'Unknown')}")
                        lines.append("")
                        lines.append(r.get("response", ""))
                        lines.append("")
                    lines.append("</details>")
                    lines.append("")

                stage2 = assistant.get("stage2", [])
                if stage2:
                    lines.append("<details>")
                    lines.append("<summary>Stage 2: Peer Rankings</summary>")
                    lines.append("")
                    for r in stage2:
                        lines.append(f"### {r.get('model', 'Unknown')}")
                        lines.append("")
                        lines.append(r.get("ranking", ""))
                        lines.append("")
                    lines.append("</details>")
                    lines.append("")

                lines.append("---")
                lines.append("")
        i += 1

    md_content = "\n".join(lines)
    safe_title = "".join(c if c.isalnum() or c in " -_" else "" for c in title).strip().replace(" ", "_")
    filename = f"{safe_title or 'conversation'}.md"

    return Response(
        content=md_content,
        media_type="text/markdown",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/conversations/{conversation_id}/message")
async def send_message(conversation_id: str, request: SendMessageRequest):
    """
    Send a message and run the 3-stage council process.
    Returns the complete response with all stages.
    """
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")

    is_first_message = len(conversation["messages"]) == 0

    if request.attachments:
        for att in request.attachments:
            if att.get("mime_type") not in ALLOWED_UPLOAD_TYPES:
                raise HTTPException(status_code=400, detail=f"File type {att.get('mime_type')} not allowed")
            if att.get("size", 0) > MAX_UPLOAD_SIZE:
                raise HTTPException(status_code=400, detail=f"File {att.get('name')} too large (max 10MB)")

    attachment_meta = None
    if request.attachments:
        attachment_meta = [
            {"name": a["name"], "mime_type": a["mime_type"], "size": a["size"]}
            for a in request.attachments
        ]

    storage.add_user_message(conversation_id, request.content, attachments=attachment_meta)

    if is_first_message:
        title = await generate_conversation_title(request.content)
        storage.update_conversation_title(conversation_id, title)

    conversation = storage.get_conversation(conversation_id)
    
    previous_messages = conversation["messages"][:-1] if len(conversation["messages"]) > 1 else []

    stage1_results, stage2_results, stage3_result, metadata = await run_full_council(
        request.content,
        previous_messages,
        council_models=request.council_models,
        chairman_model=request.chairman_model,
        attachments=request.attachments
    )

    storage.add_assistant_message(
        conversation_id,
        stage1_results,
        stage2_results,
        stage3_result
    )

    return {
        "stage1": stage1_results,
        "stage2": stage2_results,
        "stage3": stage3_result,
        "metadata": metadata
    }


@app.post("/api/conversations/{conversation_id}/message/stream")
async def send_message_stream(conversation_id: str, request: SendMessageRequest):
    """
    Send a message and stream the 3-stage council process.
    Returns Server-Sent Events as each stage completes.
    """
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")

    is_first_message = len(conversation["messages"]) == 0

    if request.attachments:
        for att in request.attachments:
            if att.get("mime_type") not in ALLOWED_UPLOAD_TYPES:
                raise HTTPException(status_code=400, detail=f"File type {att.get('mime_type')} not allowed")
            if att.get("size", 0) > MAX_UPLOAD_SIZE:
                raise HTTPException(status_code=400, detail=f"File {att.get('name')} too large (max 10MB)")

    async def event_generator():
        try:
            attachment_meta = None
            if request.attachments:
                attachment_meta = [
                    {"name": a["name"], "mime_type": a["mime_type"], "size": a["size"]}
                    for a in request.attachments
                ]

            storage.add_user_message(conversation_id, request.content, attachments=attachment_meta)

            title_task = None
            if is_first_message:
                title_task = asyncio.create_task(generate_conversation_title(request.content))

            updated_conversation = storage.get_conversation(conversation_id)
            previous_messages = updated_conversation["messages"][:-1] if len(updated_conversation["messages"]) > 1 else []

            usage_summary = _empty_usage_summary()

            council_models = request.council_models or COUNCIL_MODELS
            chairman_model = request.chairman_model or CHAIRMAN_MODEL

            # --- Stage 1: Streaming individual model responses ---
            yield f"data: {json.dumps({'type': 'stage1_start'})}\n\n"

            messages_for_stage1 = []
            if previous_messages:
                for msg in previous_messages:
                    if msg.get("role") == "user":
                        messages_for_stage1.append({"role": "user", "content": msg.get("content", "")})
                    elif msg.get("role") == "assistant" and msg.get("stage3"):
                        synthesis = msg["stage3"].get("response", "")
                        messages_for_stage1.append({"role": "assistant", "content": f"Previous synthesis: {synthesis}"})

            user_content = _build_multimodal_content(request.content, request.attachments)
            messages_for_stage1.append({"role": "user", "content": user_content})

            queue = asyncio.Queue()
            model_results = {}

            async def stream_model(model_name):
                full_content = ""
                model_usage = None
                model_cost = None
                async for event in query_model_stream(model_name, messages_for_stage1):
                    if event["type"] == "token":
                        await queue.put({"type": "stage1_token", "model": model_name, "token": event["token"]})
                        full_content += event["token"]
                    elif event["type"] == "complete":
                        full_content = event.get("content", full_content)
                        model_usage = event.get("usage")
                        model_cost = event.get("cost")
                result = {"model": model_name, "response": full_content}
                if model_usage:
                    result["usage"] = model_usage
                if model_cost:
                    result["cost"] = model_cost
                model_results[model_name] = result
                await queue.put({"type": "model_done", "model": model_name})

            tasks = [asyncio.create_task(stream_model(m)) for m in council_models]
            models_remaining = len(council_models)

            while models_remaining > 0:
                event = await queue.get()
                if event["type"] == "model_done":
                    models_remaining -= 1
                elif event["type"] == "stage1_token":
                    yield f"data: {json.dumps({'type': 'stage1_token', 'data': {'model': event['model'], 'token': event['token']}})}\n\n"

            await asyncio.gather(*tasks)

            stage1_results = [model_results[m] for m in council_models if m in model_results]
            for r in stage1_results:
                _accumulate_usage(usage_summary, "stage1", r)
            yield f"data: {json.dumps({'type': 'stage1_complete', 'data': stage1_results})}\n\n"

            # --- Stage 2: Rankings (non-streaming) ---
            yield f"data: {json.dumps({'type': 'stage2_start'})}\n\n"
            stage2_results, label_to_model = await stage2_collect_rankings(request.content, stage1_results, previous_messages, council_models=request.council_models)
            aggregate_rankings = calculate_aggregate_rankings(stage2_results, label_to_model)
            for r in stage2_results:
                _accumulate_usage(usage_summary, "stage2", r)
            yield f"data: {json.dumps({'type': 'stage2_complete', 'data': stage2_results, 'metadata': {'label_to_model': label_to_model, 'aggregate_rankings': aggregate_rankings}})}\n\n"

            # --- Stage 3: Streaming chairman synthesis ---
            yield f"data: {json.dumps({'type': 'stage3_start'})}\n\n"

            stage1_text = "\n\n".join([
                f"Model: {result['model']}\nResponse: {result['response']}"
                for result in stage1_results
            ])
            stage2_text = "\n\n".join([
                f"Model: {result['model']}\nRanking: {result['ranking']}"
                for result in stage2_results
            ])
            context_str = ""
            if previous_messages:
                context_str = "Previous conversation context:\n"
                for msg in previous_messages:
                    if msg.get("role") == "user":
                        context_str += f"- User: {msg.get('content', '')}\n"
                    elif msg.get("role") == "assistant" and msg.get("stage3"):
                        context_str += f"- Council: {msg['stage3'].get('response', '')[:300]}...\n"
                context_str += "\n"

            chairman_prompt = f"""You are the Chairman of an LLM Council. Multiple AI models have provided responses to a user's question, and then ranked each other's responses.

{context_str}Current Question: {request.content}

STAGE 1 - Individual Responses:
{stage1_text}

STAGE 2 - Peer Rankings:
{stage2_text}

Your task as Chairman is to synthesize all of this information into a single, comprehensive, accurate answer to the user's original question. Consider:
- The individual responses and their insights
- The peer rankings and what they reveal about response quality
- Any patterns of agreement or disagreement

Provide a clear, well-reasoned final answer that represents the council's collective wisdom:"""

            chairman_messages = []
            if previous_messages:
                for msg in previous_messages:
                    if msg.get("role") == "user":
                        chairman_messages.append({"role": "user", "content": msg.get("content", "")})
                    elif msg.get("role") == "assistant" and msg.get("stage3"):
                        synthesis = msg["stage3"].get("response", "")
                        chairman_messages.append({"role": "assistant", "content": f"Previous synthesis: {synthesis}"})
            chairman_messages.append({"role": "user", "content": chairman_prompt})

            stage3_content = ""
            stage3_usage = None
            stage3_cost = None
            async for event in query_model_stream(chairman_model, chairman_messages):
                if event["type"] == "token":
                    yield f"data: {json.dumps({'type': 'stage3_token', 'data': {'token': event['token']}})}\n\n"
                    stage3_content += event["token"]
                elif event["type"] == "complete":
                    stage3_content = event.get("content", stage3_content)
                    stage3_usage = event.get("usage")
                    stage3_cost = event.get("cost")

            stage3_result = {"model": chairman_model, "response": stage3_content}
            if stage3_usage:
                stage3_result["usage"] = stage3_usage
            if stage3_cost:
                stage3_result["cost"] = stage3_cost
            _accumulate_usage(usage_summary, "stage3", stage3_result)
            yield f"data: {json.dumps({'type': 'stage3_complete', 'data': stage3_result})}\n\n"

            yield f"data: {json.dumps({'type': 'usage', 'data': usage_summary})}\n\n"

            if title_task:
                title = await title_task
                storage.update_conversation_title(conversation_id, title)
                yield f"data: {json.dumps({'type': 'title_complete', 'data': {'title': title}})}\n\n"

            storage.add_assistant_message(
                conversation_id,
                stage1_results,
                stage2_results,
                stage3_result,
                usage=usage_summary
            )

            yield f"data: {json.dumps({'type': 'complete'})}\n\n"

        except Exception as e:
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        }
    )


DIST_DIR = pathlib.Path(__file__).parent.parent / "frontend" / "dist"

if DIST_DIR.exists():
    app.mount("/assets", StaticFiles(directory=str(DIST_DIR / "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        file_path = DIST_DIR / full_path
        if file_path.exists() and file_path.is_file():
            return FileResponse(str(file_path))
        return FileResponse(str(DIST_DIR / "index.html"))


if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run(app, host="0.0.0.0", port=port)
